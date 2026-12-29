import { corsHeaders, createAdminClient } from '../_shared/telegram.ts';

const jsonHeaders = { ...corsHeaders, 'Content-Type': 'application/json' };
const MEDIA_BUCKET = 'expensa-media';

function response(body: Record<string, unknown>, status: number) {
  return new Response(JSON.stringify(body), { status, headers: jsonHeaders });
}

function getVerifiedSubject(token: string): string | null {
  // verify_jwt=true makes the Supabase gateway verify the signature before this handler runs.
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, '=')));
    if (claims.iss !== `${Deno.env.get('SUPABASE_URL')}/auth/v1` || claims.role !== 'authenticated') return null;
    if (typeof claims.sub !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(claims.sub)) return null;
    return claims.sub;
  } catch {
    return null;
  }
}

async function collectUserFiles(
  admin: ReturnType<typeof createAdminClient>,
  prefix: string,
  depth = 0,
): Promise<string[]> {
  if (depth > 8) throw new Error('Storage folder nesting limit exceeded');
  const paths: string[] = [];
  const pageSize = 100;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await admin.storage.from(MEDIA_BUCKET).list(prefix, {
      limit: pageSize,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error) throw error;
    const entries = data ?? [];
    for (const entry of entries) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id === null) paths.push(...await collectUserFiles(admin, path, depth + 1));
      else paths.push(path);
    }
    if (entries.length < pageSize) break;
  }
  return paths;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return response({ error: 'Method not allowed' }, 405);

  const authorization = req.headers.get('Authorization') ?? '';
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!token) return response({ error: 'Unauthorized' }, 401);

  try {
    const userId = getVerifiedSubject(token);
    if (!userId) return response({ error: 'Unauthorized' }, 401);

    const admin = createAdminClient();
    const { data: userData, error: userError } = await admin.auth.admin.getUserById(userId);
    if (userError || !userData.user) {
      console.warn('Account deletion rejected: verified user record not found', userError?.status ?? 'no-user');
      return response({ error: 'Unauthorized' }, 401);
    }

    const { data: bucket, error: bucketError } = await admin.storage.getBucket(MEDIA_BUCKET);
    if (bucketError && bucketError.statusCode !== '404') throw bucketError;

    // Enumerate first, but do not destroy media until Auth confirms deletion.
    // Otherwise an Auth API failure could leave a live account with broken images.
    const files = bucket ? await collectUserFiles(admin, userId) : [];

    const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
    if (deleteError) {
      console.error('Account deletion failed during Auth user removal', deleteError.message);
      throw deleteError;
    }

    // Auth deletion is now committed. Attempt every cleanup batch so a single
    // failed batch does not prevent later objects from being removed.
    let storageCleanupPending = false;
    for (let start = 0; start < files.length; start += 100) {
      try {
        const { error } = await admin.storage.from(MEDIA_BUCKET).remove(files.slice(start, start + 100));
        if (error) {
          storageCleanupPending = true;
          console.error('Storage cleanup remains pending after account deletion', error.message);
        }
      } catch (cleanupError) {
        storageCleanupPending = true;
        console.error(
          'Storage cleanup remains pending after account deletion',
          cleanupError instanceof Error ? cleanupError.message : 'unknown error',
        );
      }
    }

    return response({ deleted: true, storageCleanupPending }, 200);
  } catch (error) {
    console.error('Account deletion failed', error instanceof Error ? error.message : 'unknown error');
    return response({ error: 'Account deletion failed. Please try again or contact support.' }, 500);
  }
});
