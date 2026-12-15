import type { IIpo, RegistrarCode } from '../../../models/Ipo.js';
import type { IAllotmentConsent } from '../../../models/AllotmentConsent.js';
import type { ApplicationStatus, IApplication } from '../../../models/Application.js';

export type ProviderMechanism =
  | 'NONE'
  | 'MOCK_SYNTHETIC'
  | 'OFFICIAL_API'
  | 'CSV_XLSX_IMPORT';

export type AllotmentLookupOutcome =
  | 'ALLOTTED'
  | 'NOT_ALLOTTED'
  | 'RESULT_NOT_PUBLISHED'
  | 'AMBIGUOUS'
  | 'NOT_FOUND'
  | 'PROVIDER_UNAVAILABLE'
  | 'CAPTCHA_OR_AUTH_REQUIRED'
  | 'CONSENT_REQUIRED'
  | 'FEASIBILITY_BLOCKED';

export interface RegistrarDescriptor {
  code: RegistrarCode;
  displayName: string;
  mechanism: ProviderMechanism;
  supportsPanLookup: boolean;
  supportsCsvXlsxFallback: boolean;
  requiresCaptcha: boolean;
  requiresOtp: boolean;
  hasOfficialApiConfigured: boolean;
  externalNetworkCall: boolean;
  isDevelopmentOnly: boolean;
  notes: string;
}

export type FeasibilityAction =
  | 'RUN_MOCK_PROVIDER'
  | 'RUN_AUTHORIZED_API'
  | 'IMPORT_OFFICIAL_REPORT'
  | 'WAIT_FOR_IPO_CLOSE'
  | 'ASSIGN_REGISTRAR'
  | 'ENABLE_AUTO_CHECK'
  | 'BLOCKED_EXTERNAL_ACCESS';

export interface ProviderFeasibilityReport {
  ipoId: string;
  ipoName: string;
  ipoStatus: IIpo['status'];
  registrarCode: RegistrarCode;
  registrarDisplayName: string;
  autoAllotmentCheckEnabled: boolean;
  canExecuteAutomatedPanLookup: boolean;
  supportedMechanisms: ProviderMechanism[];
  recommendedAction: FeasibilityAction;
  fallbackMechanism: 'OFFICIAL_CSV_XLSX_IMPORT' | 'MANUAL_REVIEW';
  blockers: Array<{
    code: string;
    message: string;
  }>;
  descriptor: RegistrarDescriptor;
}

export interface AllotmentLookupInput {
  applicationId: string;
  ipoId: string;
  registrarReferenceId: string;
  applicantName: string;
  pan: string;
}

export interface AllotmentLookupResult {
  outcome: AllotmentLookupOutcome;
  verifiedStatus: Extract<ApplicationStatus, 'ALLOTTED' | 'NOT_ALLOTTED'> | null;
  retainExistingStatus: boolean;
  shouldRetry: boolean;
  requiresAdminReview: boolean;
  providerCode: RegistrarCode;
  mechanism: ProviderMechanism;
  allottedUnits: number | null;
  externalReference: string;
  message: string;
}

export interface AllotmentVerificationProvider {
  readonly code: RegistrarCode;
  readonly descriptor: RegistrarDescriptor;
  lookupByPan(input: AllotmentLookupInput, ipo: IIpo): Promise<AllotmentLookupResult>;
}

export interface ApplicationVerificationEligibility {
  eligibleForAutomatedPanLookup: boolean;
  ipoFeasibility: ProviderFeasibilityReport;
  dualConsentAuthorized: boolean;
  consentSummary: {
    userGateStatus: IAllotmentConsent['userGate']['status'];
    adminGateStatus: IAllotmentConsent['adminGate']['status'];
  };
  blockReasons: string[];
}

export interface VerifyApplicationWithGuardResult {
  executedProvider: boolean;
  previousStatus: ApplicationStatus;
  nextStatus: ApplicationStatus;
  statusUpdated: boolean;
  result: AllotmentLookupResult;
  eligibility: ApplicationVerificationEligibility;
  application: IApplication;
}
