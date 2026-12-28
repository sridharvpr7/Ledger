-- Remove PostgreSQL's implicit PUBLIC EXECUTE grant from future functions created by postgres.
-- Schema-scoped revokes do not override the global PUBLIC function default.
ALTER DEFAULT PRIVILEGES FOR ROLE postgres
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
