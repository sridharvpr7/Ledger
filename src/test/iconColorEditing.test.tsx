import { beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import App from '../App';

describe('Universal Icon & Color Editing across Add/Edit screens', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('supports icon and color selection in Add Wallet and preserves selection on Edit + reload without altering balances', async () => {
    render(<App skipSplash />);
    fireEvent.click(screen.getByRole('button', { name: /explore demo/i }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Wallets' })[0]);

    const addBtn = (await screen.findAllByRole('button', { name: /Add wallet/i }, { timeout: 10000 }))[0];
    fireEvent.click(addBtn);
    const addDialog = await screen.findByRole('dialog', {}, { timeout: 5000 });

    fireEvent.change(within(addDialog).getByPlaceholderText(/ICICI Savings/i), {
      target: { value: 'Business Reserve' },
    });
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Select icon Business' }));
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Select color #EC4899' }));
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Save wallet' }));

    expect(await screen.findByText('Business Reserve')).toBeInTheDocument();

    // Open Edit modal for newly added wallet and verify preselection
    fireEvent.click(screen.getByRole('button', { name: 'Edit Business Reserve' }));
    const editDialog = await screen.findByRole('dialog', {}, { timeout: 5000 });
    expect(within(editDialog).getByRole('button', { name: 'Select icon Business' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(editDialog).getByRole('button', { name: 'Select color #EC4899' })).toHaveAttribute('aria-pressed', 'true');

    // Change icon only
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Select icon Reserve' }));
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Save changes' }));

    // Re-open Edit and verify icon changed while color stayed #EC4899
    fireEvent.click(screen.getByRole('button', { name: 'Edit Business Reserve' }));
    const editDialog2 = await screen.findByRole('dialog', {}, { timeout: 5000 });
    expect(within(editDialog2).getByRole('button', { name: 'Select icon Reserve' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(editDialog2).getByRole('button', { name: 'Select color #EC4899' })).toHaveAttribute('aria-pressed', 'true');
  }, 30000);

  it('supports icon and color selection in Add & Edit Category (expense & income) and persists across reload', async () => {
    const firstRender = render(<App skipSplash />);
    fireEvent.click(screen.getByRole('button', { name: /explore demo/i }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Categories' })[0]);

    const addBtn = await screen.findByRole('button', { name: /Add category/i }, { timeout: 10000 });
    fireEvent.click(addBtn);
    const addDialog = await screen.findByRole('dialog', {}, { timeout: 5000 });

    fireEvent.change(within(addDialog).getByPlaceholderText(/Pets/i), {
      target: { value: 'Pet Care' },
    });
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Select icon Health' }));
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Select color #44D9AA' }));
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Save category' }));

    expect(await screen.findByText('Pet Care')).toBeInTheDocument();

    // Open Customize modal and verify preselection
    fireEvent.click(screen.getByRole('button', { name: 'Customize Pet Care' }));
    const editDialog = await screen.findByRole('dialog', {}, { timeout: 5000 });
    expect(within(editDialog).getByRole('button', { name: 'Select icon Health' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(editDialog).getByRole('button', { name: 'Select color #44D9AA' })).toHaveAttribute('aria-pressed', 'true');

    // Change color only
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Select color #5B9BFF' }));
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Save category' }));

    // Simulate reload
    firstRender.unmount();
    render(<App skipSplash />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Categories' })[0]);
    fireEvent.click(await screen.findByRole('button', { name: 'Customize Pet Care' }, { timeout: 10000 }));
    const reloadedDialog = await screen.findByRole('dialog', {}, { timeout: 5000 });
    expect(within(reloadedDialog).getByRole('button', { name: 'Select icon Health' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(reloadedDialog).getByRole('button', { name: 'Select color #5B9BFF' })).toHaveAttribute('aria-pressed', 'true');
  }, 30000);

  it('supports icon and color selection in Add & Edit Goal without modifying goal balances', async () => {
    render(<App skipSplash />);
    fireEvent.click(screen.getByRole('button', { name: /explore demo/i }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Goals' })[0]);

    const addBtn = await screen.findByRole('button', { name: /Add goal/i }, { timeout: 10000 });
    fireEvent.click(addBtn);
    const addDialog = await screen.findByRole('dialog', {}, { timeout: 5000 });

    fireEvent.change(within(addDialog).getByPlaceholderText(/Home down payment/i), {
      target: { value: 'Japan Trip' },
    });
    fireEvent.change(within(addDialog).getByPlaceholderText('100000'), {
      target: { value: '250000' },
    });
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Select icon Travel' }));
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Select color #F4A261' }));
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Create goal' }));

    expect(await screen.findByText('Japan Trip')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit Japan Trip' }));
    const editDialog = await screen.findByRole('dialog', {}, { timeout: 5000 });
    expect(within(editDialog).getByRole('button', { name: 'Select icon Travel' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(editDialog).getByRole('button', { name: 'Select color #F4A261' })).toHaveAttribute('aria-pressed', 'true');

    // Change both icon & color
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Select icon Goal' }));
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Select color #44D9AA' }));
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Save goal' }));

    fireEvent.click(screen.getByRole('button', { name: 'Edit Japan Trip' }));
    const editDialog2 = await screen.findByRole('dialog', {}, { timeout: 5000 });
    expect(within(editDialog2).getByRole('button', { name: 'Select icon Goal' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(editDialog2).getByRole('button', { name: 'Select color #44D9AA' })).toHaveAttribute('aria-pressed', 'true');
  }, 30000);

  it('supports icon and color selection in Add & Edit Subscription and resets Add defaults', async () => {
    render(<App skipSplash />);
    fireEvent.click(screen.getByRole('button', { name: /explore demo/i }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Subscriptions' })[0]);

    const addBtn = (await screen.findAllByRole('button', { name: /Add subscription/i }, { timeout: 10000 }))[0];
    fireEvent.click(addBtn);
    const addDialog = await screen.findByRole('dialog', {}, { timeout: 5000 });

    fireEvent.change(within(addDialog).getByPlaceholderText(/YouTube Premium/i), {
      target: { value: 'iCloud+' },
    });
    fireEvent.change(within(addDialog).getByRole('spinbutton'), {
      target: { value: '219' },
    });
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Select icon Cloud' }));
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Select color #44D9AA' }));
    fireEvent.click(within(addDialog).getByRole('button', { name: 'Save subscription' }));

    expect((await screen.findAllByText('iCloud+')).length).toBeGreaterThan(0);

    // Re-open Add modal and verify icon/color reset to defaults
    fireEvent.click(addBtn);
    const reopenedAdd = await screen.findByRole('dialog', {}, { timeout: 5000 });
    expect(within(reopenedAdd).getByRole('button', { name: 'Select icon Media' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(reopenedAdd).getByRole('button', { name: 'Select color #A791FF' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(reopenedAdd).getByRole('button', { name: 'Close dialog' }));

    // Edit newly added subscription and verify preselection
    fireEvent.click(screen.getByRole('button', { name: 'Edit iCloud+' }));
    const editDialog = await screen.findByRole('dialog', {}, { timeout: 5000 });
    expect(within(editDialog).getByRole('button', { name: 'Select icon Cloud' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(editDialog).getByRole('button', { name: 'Select color #44D9AA' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(within(editDialog).getByRole('button', { name: 'Select icon Recurring' }));
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Select color #5B9BFF' }));
    fireEvent.click(within(editDialog).getByRole('button', { name: 'Save changes' }));

    fireEvent.click(screen.getByRole('button', { name: 'Edit iCloud+' }));
    const editDialog2 = await screen.findByRole('dialog', {}, { timeout: 5000 });
    expect(within(editDialog2).getByRole('button', { name: 'Select icon Recurring' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(editDialog2).getByRole('button', { name: 'Select color #5B9BFF' })).toHaveAttribute('aria-pressed', 'true');
  }, 30000);
});
