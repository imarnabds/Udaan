import { getEnvConfig } from '../../../config/env.js';
import type { IIpo, RegistrarCode } from '../../../models/Ipo.js';
import type {
  AllotmentLookupInput,
  AllotmentLookupResult,
  AllotmentVerificationProvider,
  RegistrarDescriptor,
} from './types.js';
import { ForbiddenError } from '../../../utils/errors.js';

export interface MockAllotmentFixture {
  outcome:
    | 'ALLOTTED'
    | 'NOT_ALLOTTED'
    | 'RESULT_NOT_PUBLISHED'
    | 'AMBIGUOUS'
    | 'NOT_FOUND'
    | 'PROVIDER_UNAVAILABLE';
  allottedUnits?: number;
  remarks?: string;
}

const mockStore = new Map<string, MockAllotmentFixture>();

function makeMockKey(ipoId: string, pan: string): string {
  return `${ipoId}:${pan.trim().toUpperCase()}`;
}

export function setMockAllotmentFixtures(
  ipoId: string,
  entries: Array<{
    pan: string;
    outcome: MockAllotmentFixture['outcome'];
    allottedUnits?: number;
    remarks?: string;
  }>,
): void {
  for (const entry of entries) {
    mockStore.set(makeMockKey(ipoId, entry.pan), {
      outcome: entry.outcome,
      allottedUnits: entry.allottedUnits,
      remarks: entry.remarks,
    });
  }
}

export function clearMockAllotmentFixtures(ipoId?: string): void {
  if (!ipoId) {
    mockStore.clear();
    return;
  }
  const prefix = `${ipoId}:`;
  for (const key of mockStore.keys()) {
    if (key.startsWith(prefix)) {
      mockStore.delete(key);
    }
  }
}

/**
 * Built-in deterministic synthetic test conventions when explicit fixtures have not been seeded:
 * - PAN starting with MOCKA -> ALLOTTED
 * - PAN starting with MOCKN -> NOT_ALLOTTED
 * - PAN starting with MOCKP -> RESULT_NOT_PUBLISHED (retains APPLIED, schedules retry)
 * - PAN starting with MOCKX -> AMBIGUOUS (retains APPLIED, sends for admin review)
 * - PAN starting with MOCKU -> PROVIDER_UNAVAILABLE (retains APPLIED, schedules retry)
 * - Any other PAN -> RESULT_NOT_PUBLISHED (conservative default: NEVER marks NOT_ALLOTTED on miss)
 */
function resolveSyntheticMockOutcome(ipoId: string, pan: string): MockAllotmentFixture {
  const cleanPan = pan.trim().toUpperCase();
  const explicit = mockStore.get(makeMockKey(ipoId, cleanPan));
  if (explicit) {
    return explicit;
  }

  if (cleanPan.startsWith('MOCKA')) {
    return {
      outcome: 'ALLOTTED',
      allottedUnits: 15,
      remarks: 'Synthetic mock allotment confirmed',
    };
  }
  if (cleanPan.startsWith('MOCKN')) {
    return {
      outcome: 'NOT_ALLOTTED',
      allottedUnits: 0,
      remarks: 'Synthetic mock non-allotment confirmed',
    };
  }
  if (cleanPan.startsWith('MOCKX')) {
    return { outcome: 'AMBIGUOUS', remarks: 'Multiple synthetic applications returned' };
  }
  if (cleanPan.startsWith('MOCKU')) {
    return { outcome: 'PROVIDER_UNAVAILABLE', remarks: 'Simulated mock registrar timeout' };
  }
  return {
    outcome: 'RESULT_NOT_PUBLISHED',
    remarks: 'No official mock result published yet for this synthetic PAN',
  };
}

export const MOCK_REGISTRAR_DESCRIPTOR: RegistrarDescriptor = {
  code: 'MOCK_REGISTRAR',
  displayName: 'Udaan Local Mock Registrar (Development Only)',
  mechanism: 'MOCK_SYNTHETIC',
  supportsPanLookup: true,
  supportsCsvXlsxFallback: true,
  requiresCaptcha: false,
  requiresOtp: false,
  hasOfficialApiConfigured: true,
  externalNetworkCall: false,
  isDevelopmentOnly: true,
  notes: 'In-process synthetic allotment provider for localhost development and testing only.',
};

export class MockAllotmentProvider implements AllotmentVerificationProvider {
  public readonly code: RegistrarCode = 'MOCK_REGISTRAR';
  public readonly descriptor = MOCK_REGISTRAR_DESCRIPTOR;

  public async lookupByPan(input: AllotmentLookupInput, ipo: IIpo): Promise<AllotmentLookupResult> {
    const config = getEnvConfig();
    if (config.nodeEnv === 'production' || !config.allotmentMockProviderEnabled) {
      throw new ForbiddenError(
        'Local mock allotment provider is disabled in this environment',
        'MOCK_PROVIDER_DISABLED',
      );
    }

    const fixture = resolveSyntheticMockOutcome(ipo._id.toString(), input.pan);
    const refTag = `MOCK-${ipo._id.toString().slice(-6).toUpperCase()}-${input.applicationId.slice(-6).toUpperCase()}`;

    switch (fixture.outcome) {
      case 'ALLOTTED':
        return {
          outcome: 'ALLOTTED',
          verifiedStatus: 'ALLOTTED',
          retainExistingStatus: false,
          shouldRetry: false,
          requiresAdminReview: false,
          providerCode: this.code,
          mechanism: 'MOCK_SYNTHETIC',
          allottedUnits: fixture.allottedUnits ?? 1,
          externalReference: refTag,
          message: fixture.remarks || 'Official allotment confirmed via local mock registrar.',
        };
      case 'NOT_ALLOTTED':
        return {
          outcome: 'NOT_ALLOTTED',
          verifiedStatus: 'NOT_ALLOTTED',
          retainExistingStatus: false,
          shouldRetry: false,
          requiresAdminReview: false,
          providerCode: this.code,
          mechanism: 'MOCK_SYNTHETIC',
          allottedUnits: 0,
          externalReference: refTag,
          message: fixture.remarks || 'Official non-allotment confirmed via local mock registrar.',
        };
      case 'RESULT_NOT_PUBLISHED':
        return {
          outcome: 'RESULT_NOT_PUBLISHED',
          verifiedStatus: null,
          retainExistingStatus: true,
          shouldRetry: true,
          requiresAdminReview: false,
          providerCode: this.code,
          mechanism: 'MOCK_SYNTHETIC',
          allottedUnits: null,
          externalReference: refTag,
          message:
            fixture.remarks || 'Allotment result is not yet published; retaining Applied status.',
        };
      case 'AMBIGUOUS':
        return {
          outcome: 'AMBIGUOUS',
          verifiedStatus: null,
          retainExistingStatus: true,
          shouldRetry: false,
          requiresAdminReview: true,
          providerCode: this.code,
          mechanism: 'MOCK_SYNTHETIC',
          allottedUnits: null,
          externalReference: refTag,
          message:
            fixture.remarks || 'Registrar returned ambiguous response; sent for admin review.',
        };
      case 'PROVIDER_UNAVAILABLE':
        return {
          outcome: 'PROVIDER_UNAVAILABLE',
          verifiedStatus: null,
          retainExistingStatus: true,
          shouldRetry: true,
          requiresAdminReview: true,
          providerCode: this.code,
          mechanism: 'MOCK_SYNTHETIC',
          allottedUnits: null,
          externalReference: refTag,
          message:
            fixture.remarks || 'Mock registrar temporarily unavailable; retaining Applied status.',
        };
      case 'NOT_FOUND':
      default:
        return {
          outcome: 'NOT_FOUND',
          verifiedStatus: null,
          retainExistingStatus: true,
          shouldRetry: true,
          requiresAdminReview: true,
          providerCode: this.code,
          mechanism: 'MOCK_SYNTHETIC',
          allottedUnits: null,
          externalReference: refTag,
          message:
            fixture.remarks ||
            'No record returned by registrar; retaining Applied status for retry or admin review.',
        };
    }
  }
}
