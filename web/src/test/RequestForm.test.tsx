import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REQUEST_SAMPLE_PRESETS, RequestForm } from '../RequestForm';
import type { ServiceType } from '../api';
import * as api from '../api';
import * as hybrid from '../hybrid';
import { PHOTO_LIMIT, readPhoto } from '../PhotoInput';

vi.mock('../api', async () => {
  const actual = await vi.importActual<typeof import('../api')>('../api');
  return {
    ...actual,
    submitRequest: vi.fn(),
    lookupCustomer: vi.fn(),
    loadAccount: vi.fn(),
  };
});

const receipt = { id: 'req_test_123', status: 'new' as const, created_at: '2026-11-20T12:00:00Z' };
const png = new File([new Uint8Array([137, 80, 78, 71])], 'issue.png', { type: 'image/png' });

function Form() {
  const [service, setService] = useState<ServiceType>('hvac');
  return <RequestForm service={service} onServiceChange={setService} />;
}

async function fill() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText(/Full name/), ' Test Customer ');
  await user.type(screen.getByLabelText(/Phone number/), '+1 202 555 0199');
  await user.type(screen.getByLabelText(/What’s going on/), ' AC is not cooling. Gate code is 4821. ');
  return user;
}

beforeEach(() => {
  vi.mocked(api.lookupCustomer).mockResolvedValue(null);
  vi.mocked(api.submitRequest).mockResolvedValue(receipt);
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:test-photo') });
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
});

describe('Cloud Firestore customer request form', () => {
  it('scrubs gate codes on-device before submitting to Cloud Firestore and shows receipt', async () => {
    render(<Form />);
    const user = await fill();
    await user.selectOptions(screen.getByLabelText(/Service type/), 'plumbing');
    await user.type(screen.getByLabelText(/Service address/), '  418 Willow Glen Way  ');
    await user.click(screen.getByRole('button', { name: /Send service request/ }));

    expect(await screen.findByText('req_test_123')).toBeInTheDocument();
    expect(api.submitRequest).toHaveBeenCalledWith({
      customer_name: 'Test Customer',
      phone: '+1 202 555 0199',
      service_type: 'plumbing',
      description: 'AC is not cooling. Gate code [REDACTED_CODE].',
      address: '418 Willow Glen Way',
    });
    expect(screen.getByText(/An appointment has not been scheduled/)).toBeInTheDocument();
  });

  it('prevents duplicate submissions while saving to Firestore', async () => {
    let finish!: (value: typeof receipt) => void;
    vi.mocked(api.submitRequest).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    render(<Form />);
    const user = await fill();
    await user.dblClick(screen.getByRole('button', { name: /Send service request/ }));
    expect(api.submitRequest).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /Saving to Cloud Firestore/ })).toBeDisabled();
    finish(receipt);
    expect(await screen.findByText('req_test_123')).toBeInTheDocument();
  });

  it('validates required fields and phone digit bounds before calling Firestore', async () => {
    render(<Form />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Send service request/ }));
    expect(api.submitRequest).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/Full name/), '   ');
    await user.type(screen.getByLabelText(/Phone number/), 'abc');
    await user.type(screen.getByLabelText(/What’s going on/), 'Test');
    await user.click(screen.getByRole('button', { name: /Send service request/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('at least 7 digits');
    expect(api.submitRequest).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(/Full name/));
    await user.type(screen.getByLabelText(/Full name/), 'Ada Lovelace');
    await user.clear(screen.getByLabelText(/Phone number/));
    await user.type(screen.getByLabelText(/Phone number/), '555-123-4567 x9');
    await user.click(screen.getByRole('button', { name: /Send service request/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('7 to 15 digits');
    expect(api.submitRequest).not.toHaveBeenCalled();
  });

  it('includes a chosen photo and revokes its preview URL after submission', async () => {
    render(<Form />);
    const user = await fill();
    await user.upload(screen.getByLabelText(/Add a photo/), png);
    expect(await screen.findByAltText('Selected service request attachment')).toHaveAttribute('src', 'blob:test-photo');
    await user.click(screen.getByRole('button', { name: /Send service request/ }));
    expect(await screen.findByText('req_test_123')).toBeInTheDocument();
    expect(vi.mocked(api.submitRequest).mock.calls[0]?.[0]?.photo).toEqual({
      media_type: 'image/png',
      image_base64: 'iVBORw==',
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:test-photo');
  });

  it('rejects unsupported and oversized photos', async () => {
    await expect(readPhoto(new File(['x'], 'bad.svg', { type: 'image/svg+xml' }))).rejects.toThrow('JPEG, PNG, or WebP');
    await expect(readPhoto(new File([], 'empty.png', { type: 'image/png' }))).rejects.toThrow('5 MB');
    const huge = new File(['x'], 'large.jpg', { type: 'image/jpeg' });
    Object.defineProperty(huge, 'size', { value: PHOTO_LIMIT + 1 });
    await expect(readPhoto(huge)).rejects.toThrow('5 MB');
  });

  it('populates 1-click Emergency and Dead-Zone presets, runs triage, and scrubs PII on submit', async () => {
    expect(REQUEST_SAMPLE_PRESETS).toHaveLength(3);
    vi.spyOn(hybrid, 'triageServiceRequest').mockResolvedValueOnce({
      service: 'hvac',
      urgency: 'urgent',
      summary: 'Sub-basement air handler lockout E4 in cellular dead zone.',
      safetySteps: ['Check condensate trap before resetting breaker'],
      where: 'on_device',
      latencyMs: 64,
      mode: 'prefer_on_device' as hybrid.HybridTriage['mode'],
    });

    render(<Form />);
    const user = userEvent.setup();
    const presetGroup = screen.getByRole('group', { name: /1-Click Sample Emergency and Dead-Zone Presets/i });
    expect(presetGroup).toBeInTheDocument();

    const deadZoneButton = screen.getByRole('button', { name: /Dead-Zone Basement HVAC/i });
    await user.click(deadZoneButton);
    expect(deadZoneButton).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText(/Service type/)).toHaveValue('hvac');
    expect(screen.getByLabelText(/Full name/)).toHaveValue('Maya Patel');
    expect(screen.getByLabelText(/Phone number/)).toHaveValue('+1 408 555 0142');
    expect(screen.getByLabelText(/Service address/)).toHaveValue('418 Willow Glen Way, San Jose, CA');
    expect((screen.getByLabelText(/What’s going on/) as HTMLTextAreaElement).value).toContain(
      'cellular dead zone (0 bars)',
    );

    await user.click(screen.getByRole('button', { name: /Sort & safety triage on device/i }));
    expect(await screen.findByText(/Sub-basement air handler lockout E4/i)).toBeInTheDocument();

    // Switch to Gas Leak Emergency preset and submit with automatic local PII scrubbing
    const gasButton = screen.getByRole('button', { name: /Gas Leak Emergency/i });
    await user.click(gasButton);
    expect(gasButton).toHaveAttribute('aria-pressed', 'true');
    expect(deadZoneButton).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText(/Service type/)).toHaveValue('plumbing');
    expect(screen.getByLabelText(/Full name/)).toHaveValue('Carlos Ramirez');

    await user.click(screen.getByRole('button', { name: /Send service request/ }));
    expect(await screen.findByText('req_test_123')).toBeInTheDocument();
    const submitted = vi.mocked(api.submitRequest).mock.calls[0]?.[0];
    expect(submitted?.customer_name).toBe('Carlos Ramirez');
    expect(submitted?.service_type).toBe('plumbing');
    expect(submitted?.description).toContain('[REDACTED_CODE]');
    expect(submitted?.description).not.toContain('4821#');
    expect(submitted?.description).not.toContain('9012');
  });
});
