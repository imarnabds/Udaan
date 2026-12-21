import { getEnvConfig } from '../../../config/env.js';
import type { IAllotmentConsent } from '../../../models/AllotmentConsent.js';
import type { IApplication } from '../../../models/Application.js';
import type { IIpo, RegistrarCode } from '../../../models/Ipo.js';
import { isConsentDualAuthorized } from '../consentService.js';
import { getRegistrarDescriptor } from './providerRegistry.js';
import type {
  ApplicationVerificationEligibility,
  FeasibilityAction,
  ProviderFeasibilityReport,
  ProviderMechanism,
} from './types.js';

export function assessIpoProviderFeasibility(ipo: IIpo): ProviderFeasibilityReport {
  const config = getEnvConfig();
  const registrarCode: RegistrarCode = ipo.registrarCode ?? 'NONE';
  const descriptor = getRegistrarDescriptor(registrarCode);
  const blockers: Array<{ code: string; message: string }> = [];

  if (!ipo.isActive) {
    blockers.push({
      code: 'IPO_INACTIVE',
      message: 'IPO is marked inactive.',
    });
  }

  if (ipo.status !== 'CLOSED' && ipo.status !== 'LISTED') {
    blockers.push({
      code: 'IPO_NOT_CLOSED',
      message: `IPO status is "${ipo.status}". Allotment checks are only eligible once an IPO is CLOSED or LISTED.`,
    });
  }

  if (registrarCode === 'NONE') {
    blockers.push({
      code: 'REGISTRAR_UNASSIGNED',
      message: 'No registrar or mock provider has been assigned to this IPO yet.',
    });
  }

  if (!ipo.autoAllotmentCheckEnabled) {
    blockers.push({
      code: 'AUTO_CHECK_DISABLED',
      message: 'Automated allotment checking is turned off for this IPO.',
    });
  }

  const supportedMechanisms: ProviderMechanism[] = ['CSV_XLSX_IMPORT'];
  let canExecuteAutomatedPanLookup = false;
  let recommendedAction: FeasibilityAction = 'IMPORT_OFFICIAL_REPORT';

  if (registrarCode === 'MOCK_REGISTRAR') {
    if (config.nodeEnv === 'production' || !config.allotmentMockProviderEnabled) {
      blockers.push({
        code: 'MOCK_PROVIDER_DISABLED',
        message: 'Local mock registrar provider is disabled in the current environment.',
      });
    } else {
      supportedMechanisms.unshift('MOCK_SYNTHETIC');
      if (blockers.length === 0) {
        canExecuteAutomatedPanLookup = true;
        recommendedAction = 'RUN_MOCK_PROVIDER';
      }
    }
  } else if (registrarCode !== 'NONE') {
    if (descriptor.requiresCaptcha) {
      blockers.push({
        code: 'CAPTCHA_PROTECTED_PORTAL',
        message: `${descriptor.displayName} public portal enforces CAPTCHA; anti-bot bypass is prohibited.`,
      });
    }
    if (descriptor.requiresOtp) {
      blockers.push({
        code: 'OTP_PROTECTED_PORTAL',
        message: `${descriptor.displayName} requires interactive OTP verification.`,
      });
    }
    if (!descriptor.hasOfficialApiConfigured || !config.allotmentExternalProvidersEnabled) {
      blockers.push({
        code: 'EXTERNAL_API_NOT_AUTHORIZED',
        message: `${descriptor.displayName} does not have an authorized external PAN verification API enabled. External PAN transmission is blocked.`,
      });
    }
    recommendedAction = 'IMPORT_OFFICIAL_REPORT';
  }

  if (!canExecuteAutomatedPanLookup && registrarCode !== 'NONE' && blockers.length > 0) {
    if (!ipo.isActive || (ipo.status !== 'CLOSED' && ipo.status !== 'LISTED')) {
      recommendedAction = 'WAIT_FOR_IPO_CLOSE';
    } else if (!ipo.autoAllotmentCheckEnabled && registrarCode === 'MOCK_REGISTRAR') {
      recommendedAction = 'ENABLE_AUTO_CHECK';
    } else if (registrarCode !== 'MOCK_REGISTRAR') {
      recommendedAction = 'IMPORT_OFFICIAL_REPORT';
    }
  } else if (registrarCode === 'NONE') {
    recommendedAction = 'ASSIGN_REGISTRAR';
  }

  return {
    ipoId: ipo._id.toString(),
    ipoName: ipo.ipoName,
    ipoStatus: ipo.status,
    registrarCode,
    registrarDisplayName: descriptor.displayName,
    autoAllotmentCheckEnabled: Boolean(ipo.autoAllotmentCheckEnabled),
    canExecuteAutomatedPanLookup,
    supportedMechanisms,
    recommendedAction,
    fallbackMechanism: 'OFFICIAL_CSV_XLSX_IMPORT',
    blockers,
    descriptor,
  };
}

export function assessApplicationVerificationEligibility(params: {
  ipo: IIpo;
  application: IApplication;
  consent?: IAllotmentConsent | null;
}): ApplicationVerificationEligibility {
  const ipoFeasibility = assessIpoProviderFeasibility(params.ipo);
  const userGateStatus = params.consent?.userGate.status ?? 'PENDING';
  const adminGateStatus = params.consent?.adminGate.status ?? 'PENDING';
  const dualConsentAuthorized = isConsentDualAuthorized(params.consent);
  const blockReasons: string[] = [];

  if (params.application.isDeleted) {
    blockReasons.push('Application is soft-deleted.');
  }
  if (params.application.status !== 'APPLIED') {
    blockReasons.push(`Application already has terminal status "${params.application.status}".`);
  }
  if (userGateStatus !== 'GRANTED') {
    blockReasons.push(`User authorization gate is "${userGateStatus}" (requires GRANTED).`);
  }
  if (adminGateStatus !== 'VERIFIED') {
    blockReasons.push(
      `Admin PAN-holder verification gate is "${adminGateStatus}" (requires VERIFIED).`,
    );
  }
  if (!ipoFeasibility.canExecuteAutomatedPanLookup) {
    for (const blocker of ipoFeasibility.blockers) {
      blockReasons.push(blocker.message);
    }
  }

  const eligibleForAutomatedPanLookup =
    !params.application.isDeleted &&
    params.application.status === 'APPLIED' &&
    dualConsentAuthorized &&
    ipoFeasibility.canExecuteAutomatedPanLookup;

  return {
    eligibleForAutomatedPanLookup,
    ipoFeasibility,
    dualConsentAuthorized,
    consentSummary: {
      userGateStatus,
      adminGateStatus,
    },
    blockReasons,
  };
}
