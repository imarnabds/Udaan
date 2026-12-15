import type { RegistrarCode } from '../../../models/Ipo.js';
import {
  EXTERNAL_REGISTRAR_DESCRIPTORS,
  ExternalRegistrarStubProvider,
} from './externalRegistrarStubProvider.js';
import { MOCK_REGISTRAR_DESCRIPTOR, MockAllotmentProvider } from './mockAllotmentProvider.js';
import type { AllotmentVerificationProvider, RegistrarDescriptor } from './types.js';

export const NONE_REGISTRAR_DESCRIPTOR: RegistrarDescriptor = {
  code: 'NONE',
  displayName: 'Unassigned / Manual Admin Review Only',
  mechanism: 'NONE',
  supportsPanLookup: false,
  supportsCsvXlsxFallback: true,
  requiresCaptcha: false,
  requiresOtp: false,
  hasOfficialApiConfigured: false,
  externalNetworkCall: false,
  isDevelopmentOnly: false,
  notes: 'Assign a registrar or import official CSV/XLSX reports to verify allotments.',
};

const providers = new Map<RegistrarCode, AllotmentVerificationProvider>([
  ['MOCK_REGISTRAR', new MockAllotmentProvider()],
  ['KFINTECH', new ExternalRegistrarStubProvider('KFINTECH')],
  ['LINKINTIME', new ExternalRegistrarStubProvider('LINKINTIME')],
  ['BIGSHARE', new ExternalRegistrarStubProvider('BIGSHARE')],
  ['CAMEO', new ExternalRegistrarStubProvider('CAMEO')],
  ['SKYLINE', new ExternalRegistrarStubProvider('SKYLINE')],
]);

export function getRegistrarDescriptor(code: RegistrarCode): RegistrarDescriptor {
  if (code === 'NONE') return NONE_REGISTRAR_DESCRIPTOR;
  if (code === 'MOCK_REGISTRAR') return MOCK_REGISTRAR_DESCRIPTOR;
  return EXTERNAL_REGISTRAR_DESCRIPTORS[code];
}

export function listAllRegistrarDescriptors(): RegistrarDescriptor[] {
  return [
    NONE_REGISTRAR_DESCRIPTOR,
    MOCK_REGISTRAR_DESCRIPTOR,
    ...Object.values(EXTERNAL_REGISTRAR_DESCRIPTORS),
  ];
}

export function getVerificationProvider(
  code: RegistrarCode,
): AllotmentVerificationProvider | null {
  return providers.get(code) ?? null;
}
