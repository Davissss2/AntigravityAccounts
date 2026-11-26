/**
 * Account Entity — Core domain model
 *
 * Represents a user's Antigravity/Google account.
 * This is a pure data model with no framework dependencies.
 */

/** Account subscription plan types */
export enum AccountPlan {
  FREE = 'free',
  TRIAL = 'trial',
  PRO = 'pro',
  PREMIUM = 'premium',
  ULTRA = 'ultra',
  ENTERPRISE = 'enterprise',
  UNKNOWN = 'unknown',
}

/** Account health/connection status */
export enum AccountStatus {
  ACTIVE = 'active',
  LOW_BALANCE = 'low_balance',
  DEPLETED = 'depleted',
  TOKEN_EXPIRED = 'token_expired',
  /**
   * The stored token works for quota calls but lacks the `aicode` scope the
   * Antigravity agent needs, so the agent signs the account out. The card must
   * not claim the account is usable until it is re-consented in place.
   */
  SCOPE_MISSING = 'scope_missing',
  ERROR = 'error',
  INELIGIBLE = 'ineligible',
}

/** Core account data structure */
export interface Account {
  /** Google account email (unique identifier) */
  email: string;

  /** Display name from Google profile */
  name: string;

  /** User-defined alias (optional, e.g., "Work Account") */
  alias?: string;

  /** Profile picture URL */
  avatarUrl?: string;

  /** GCP project ID (for Enterprise accounts) */
  projectId?: string;

  /** Subscription plan */
  plan: AccountPlan;

  /** Raw/display plan label from Google (e.g. "Google AI Ultra", "Google AI Pro", "Trial") */
  planLabel?: string;

  /** Current account status */
  status: AccountStatus;

  /** Map of model names to their remaining credits/quotas */
  balances: Record<string, any>;

  /** Maximum credits for the plan (if known) */
  maxCredits?: number;

  /** Timestamp when the account was added (ISO string) */
  addedAt: string;

  /** Timestamp of last balance refresh (ISO string) */
  lastRefreshedAt?: string;

  /** Whether this account is currently active in Antigravity */
  isActive: boolean;

  /** Whether a device profile has been generated for this account */
  hasDeviceProfile: boolean;

  /** Workflow / category ID this account belongs to (optional) */
  workflow?: string;

  /** Exact reason returned by Google loadCodeAssist when free-tier is ineligible */
  ineligibleReason?: string;

  /** Google verification/appeal URL returned in ineligibleTiers (if any) */
  ineligibleUrl?: string;

  /** True when the user manually tagged this account as ineligible to quarantine it */
  manualIneligible?: boolean;
}

/** Minimal data needed to create a new account after OAuth */
export interface AccountCreationData {
  email: string;
  name: string;
  avatarUrl?: string;
  projectId?: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // Unix timestamp in seconds
  /** GCP Terms of Service acceptance flag (auto-corrected based on email domain) */
  isGcpTos?: boolean;
  /** Workflow ID this account belongs to (optional) */
  workflow?: string;
}

/** Token pair stored in SecretStorage */
export interface AccountTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // Unix timestamp in seconds
  /**
   * Scopes Google granted to this token set, as reported by the token endpoint.
   * Undefined means "not observed yet"; an empty list is never assumed.
   */
  scopes?: string[];
}

/** Summary for quick-pick / status bar display */
export interface AccountSummary {
  email: string;
  displayName: string; // alias || name || email
  alias?: string;
  avatarUrl?: string;
  plan?: AccountPlan;
  planLabel?: string;
  balances?: Record<string, any>;
  status: AccountStatus;
  isActive: boolean;
  workflow?: string;
  ineligibleReason?: string;
  ineligibleUrl?: string;
  manualIneligible?: boolean;
}
