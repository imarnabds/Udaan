import type { IIpo, RegistrarCode } from '../../../models/Ipo.js';
import type {
  AllotmentLookupInput,
  AllotmentLookupResult,
  AllotmentVerificationProvider,
  RegistrarDescriptor,
} from './types.js';

export const EXTERNAL_REGISTRAR_DESCRIPTORS: Record<
  Exclude<RegistrarCode, 'NONE' | 'MOCK_REGISTRAR'>,
  RegistrarDescriptor
> = {
  KFINTECH: {
    code: 'KFINTECH',
    displayName: 'KFin Technologies (KFintech)',
    mechanism: 'CSV_XLSX_IMPORT',
    supportsPanLookup: false,
    supportsCsvXlsxFallback: true,
    requiresCaptcha: true,
    requiresOtp: false,
    hasOfficialApiConfigured: false,
    externalNetworkCall: false,
    isDevelopmentOnly: false,
    notes:
      'Public web status page is CAPTCHA-protected. Automated PAN lookup requires authorized official API access; use official CSV/XLSX import.',
  },
  LINKINTIME: {
    code: 'LINKINTIME',
    displayName: 'MUFG Intime (Link Intime India)',
    mechanism: 'CSV_XLSX_IMPORT',
    supportsPanLookup: false,
    supportsCsvXlsxFallback: true,
    requiresCaptcha: true,
    requiresOtp: false,
    hasOfficialApiConfigured: false,
    externalNetworkCall: false,
    isDevelopmentOnly: false,
    notes:
      'Public web status page requires interactive verification/anti-bot controls. Automated lookup disabled until authorized API exists; use official CSV/XLSX import.',
  },
  BIGSHARE: {
    code: 'BIGSHARE',
    displayName: 'Bigshare Services',
    mechanism: 'CSV_XLSX_IMPORT',
    supportsPanLookup: false,
    supportsCsvXlsxFallback: true,
    requiresCaptcha: true,
    requiresOtp: false,
    hasOfficialApiConfigured: false,
    externalNetworkCall: false,
    isDevelopmentOnly: false,
    notes:
      'Public web status page uses CAPTCHA challenge. Direct PAN requests blocked; use official CSV/XLSX import.',
  },
  CAMEO: {
    code: 'CAMEO',
    displayName: 'Cameo Corporate Services',
    mechanism: 'CSV_XLSX_IMPORT',
    supportsPanLookup: false,
    supportsCsvXlsxFallback: true,
    requiresCaptcha: true,
    requiresOtp: false,
    hasOfficialApiConfigured: false,
    externalNetworkCall: false,
    isDevelopmentOnly: false,
    notes:
      'Public portal requires CAPTCHA verification. Direct external PAN lookup is blocked; use official CSV/XLSX import.',
  },
  SKYLINE: {
    code: 'SKYLINE',
    displayName: 'Skyline Financial Services',
    mechanism: 'CSV_XLSX_IMPORT',
    supportsPanLookup: false,
    supportsCsvXlsxFallback: true,
    requiresCaptcha: true,
    requiresOtp: false,
    hasOfficialApiConfigured: false,
    externalNetworkCall: false,
    isDevelopmentOnly: false,
    notes:
      'No authorized automated API configured. External PAN requests are disabled; use official CSV/XLSX import.',
  },
};

/**
 * Guarded adapter for official external registrars.
 * Intentionally never performs unauthorized scraping, CAPTCHA/OTP bypass, or unapproved external PAN HTTP calls.
 */
export class ExternalRegistrarStubProvider implements AllotmentVerificationProvider {
  public readonly code: Exclude<RegistrarCode, 'NONE' | 'MOCK_REGISTRAR'>;
  public readonly descriptor: RegistrarDescriptor;

  constructor(code: Exclude<RegistrarCode, 'NONE' | 'MOCK_REGISTRAR'>) {
    this.code = code;
    this.descriptor = EXTERNAL_REGISTRAR_DESCRIPTORS[code];
  }

  public async lookupByPan(
    _input: AllotmentLookupInput,
    _ipo: IIpo,
  ): Promise<AllotmentLookupResult> {
    return {
      outcome: 'CAPTCHA_OR_AUTH_REQUIRED',
      verifiedStatus: null,
      retainExistingStatus: true,
      shouldRetry: false,
      requiresAdminReview: true,
      providerCode: this.code,
      mechanism: 'CSV_XLSX_IMPORT',
      allottedUnits: null,
      externalReference: '',
      message: `${this.descriptor.displayName} does not have an authorized automated PAN API enabled; retaining Applied status. Use official CSV/XLSX report import.`,
    };
  }
}
