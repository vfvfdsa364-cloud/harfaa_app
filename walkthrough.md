# Security Summary

**Reviewed Files**: 22
**Issues Resolved**: 10

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Client PII Storage & Logout Wipe | `src/lib/local-vault.ts`, `src/lib/store.ts`, `src/lib/form-keep.ts`, `src/lib/device-key.ts`, `src/lib/phone.ts` | 1 | Customer profiles, drafts, and device numbers were stored in plain `localStorage`, and logout left several keys behind. | Medium | Fixed | Sealed sensitive local records with authenticated encryption (`enc$hv1$`), wiped all client keys and vault secret synchronously on logout, and persisted unsent orders in an encrypted offline retry queue. |
| Session Hijacking & Idle Lifetime | `src/lib/access.server.ts` | 120 | Account sessions lacked User-Agent binding and idle timeout enforcement. | High | Fixed | Added `ua_hash` and `seen_at` columns with a 4-hour idle limit, rejecting mismatched User-Agent headers and revoking stale sessions automatically. |
| Owner PIN Rotation | `src/lib/owner-guard.server.ts` | 254 | Changing the owner PIN left older owner session tokens active. | High | Fixed | Revoked all other `owner_sessions` upon PIN change, restored `"disputes"` authorization in `requireOwner`, and logged the rotation to `shield_audit_log`. |
| Price, Earned & Status Tampering | `src/lib/live-jobs.ts`, `src/lib/order-life-api.ts` | 211 | Client `pushLiveJob` updates could manipulate `earned`, prematurely mark craft jobs `done`, or overwrite ratings and bonuses; `confirmWork` also needed blocking-dispute verification. | High | Fixed | Enforced server-authoritative `mergeLive` transitions, locked quotes past the `go` stage, computed `earned` server-side, restricted party ratings to write-once per role, and called `assertOrderCanCloseServer` on closure. |
| Online Wallet Amount Bypass | `src/lib/customer-wallet.server.ts` | 309 | Online wallet payments accepted arbitrary requested amounts and allowed payment before an order reached active agreement stages. | High | Fixed | Verified order status/stage (`go`/`arrived`/`pay`/`work`/`done`) and required `requestedAmount === agreedAmount` when an agreed quote exists. |
| Horizontal Access on Cash & Holds | `src/lib/wallet.ts` | 532 | `settleCash` permitted unassigned jobs when `makerId` was empty, and `holdCredit` did not compare the acting captain against `live_jobs.maker_id`. | High | Fixed | Rejected empty `makerId` in `settleCash` and verified assigned captain ownership against `live_jobs` before `holdCredit` runs `chargeJob`. |
| PII & GPS Coordinates in Logs | `src/lib/match-desk.server.ts` | 23 | Dispatch logs emitted full phone numbers and raw customer/captain GPS coordinates. | Medium | Fixed | Masked phone numbers with `maskPhone()` and removed raw GPS coordinates from server logs. |
| Internal Error Detail Exposure | `src/lib/error-component.tsx` | 12 | Error fallback screens could surface connection strings or internal configuration terms directly in the UI. | Medium | Fixed | Scrubbed PostgreSQL URIs, internal secret variable names, and low-level socket errors before rendering error text. |
| SQLi Probe Filtering | `src/lib/security.ts` | 62 | `isAttackUrl` checked `union select` and path traversal but missed boolean SQLi tautology probes such as `' OR 1=1--`. | Medium | Fixed | Added boolean SQLi tautology and stacked DDL detection patterns to `isAttackUrl`. |
| PostgreSQL Row-Level Isolation & Idempotency | `migrations/0049_dual_security_shield.sql` | 1 | Sensitive tables lacked explicit RLS definitions and a dedicated replay-prevention idempotency ledger. | Medium | Fixed | Created `security_idempotency_keys` and enabled PostgreSQL Row Level Security policies across 26 sensitive tables (note: production Neon runtime should use a non-owner/non-superuser DB role for full DB-user RLS enforcement). |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Environment Secrets & Keys | `.env.example`, `src/lib/db.ts` | Server secrets (`DATABASE_URL`, `SESSION_SECRET`, `SHIELD_BACKUP_KEY`, `SHIELD_WATCHDOG_SECRET`, payment secrets) remain server-only; zero `VITE_` secret exposure. |
| SQL Parameterization & Identifier Safety | `src/lib/shield.server.ts`, `src/lib/security-rate.server.ts` | All dynamic queries use parameterized tagged templates, and backup row-count checks validate strict allowlisted table names before querying. |
| CSRF & Origin Validation | `src/lib/security.ts`, `server/middleware/grok-pwa.ts` | State-changing requests verify `Origin`, `Referer`, and `Sec-Fetch-Site` against `harfaa.com` and block cross-site POSTs. |
| Encryption & Password Hashing | `src/lib/shield-crypto.server.ts` | Backup payloads use AES-256-GCM authenticated encryption, and shield secrets use Argon2id/scrypt hashing with timing-safe comparison. |
| Dispute & Official ID Guardrails | `src/lib/harfaa-dispute-guard.server.ts`, `src/lib/official-id-guard.server.ts` | Participants are verified per order on dispute routes, and blocking disputes prevent order closure across both `pushLiveJob` and `confirmWork`. |

## PoC Verification

### Unilateral Order Completion & Price/Earned Tampering via `pushLiveJob`
#### Summary
| Field | Value |
|---|---|
| Issue Type | Business Logic & Price/Status Integrity Bypass |
| Impact | High |
| Affected File | `src/lib/live-jobs.ts:211-320` |
| Test Scenario | Captain sends `pushLiveJob` on an active craft order (`tradeId: "electrician"`, `stage: "work"`) with `status: "done"`, `earned: 9999999`, `quote: 1000`, `rating: 5`, and `prize: 20000`. |

#### How It Was Fixed
`mergeLive()` enforces monotonic stages, freezes `quote` once an order reaches `go` or is paid online, ignores client-supplied `earned` before completion, strips `prize`, restricts `rating` to customer-only once, and blocks captain-triggered `done` on non-distance-fare crafts while preserving ride closure (`car-taxi`, `kia-cargo`).

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Payload enters `pushLiveJob` validator `asLive()` in `src/lib/live-jobs.ts` | Input normalized and actor verified |
| 2 | `mergeLive(prev, next)` evaluates `locked` and `fromCaptain` at `src/lib/live-jobs.ts:211-265` | Tampered `quote` and `earned` discarded; `rating`/`prize` ignored; `status` remains `"accepted"` |
| 3 | Verified by unit test 3 in `src/lib/dual-shield.test.ts` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Neither client role can forge locked quotes, pre-completion earnings, bonuses, or opposing-party ratings.

### Horizontal Wallet Settlement & Hold Bypass
#### Summary
| Field | Value |
|---|---|
| Issue Type | Horizontal Access Control Bypass (IDOR) |
| Impact | High |
| Affected File | `src/lib/wallet.ts:532-540`, `src/lib/customer-wallet.server.ts:309-340` |
| Test Scenario | Authenticated captain calls `holdCredit` referencing a job assigned to another captain, or calls `settleCash` on a job with empty `makerId`; customer calls `payCaptainFromCustomerWalletServer` with a tampered `amount` smaller than `quote`. |

#### How It Was Fixed
`settleCash` rejects any empty or mismatched `makerId`, `holdCredit` queries `live_jobs` to ensure `maker_id` matches the acting captain, and `payCaptainFromCustomerWalletServer` checks stage progression and requires `requestedAmount === agreedAmount`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request enters `settleCash` or `holdCredit` (`src/lib/wallet.ts`) or `payCaptainFromCustomerWalletServer` (`src/lib/customer-wallet.server.ts`) | Actor authenticated via device/session key |
| 2 | Server loads authoritative `live_jobs` record and checks ownership, stage, and `agreedAmount` | Unauthorized or mismatched request throws an error before ledger mutation |
| 3 | Verified by tests 2 and 3 in `src/lib/dual-shield.test.ts` | **Handled Safely** |

#### Conclusion
**Fix Verified** - Wallet settlements, commission holds, and online transfers are locked strictly to the authorized order participants and agreed price.

### Client Local Vault Tampering, Logout Leakage & Replay Attacks
#### Summary
| Field | Value |
|---|---|
| Issue Type | Cleartext Client Storage, Stale Logout Keys & Payment Replay |
| Impact | High |
| Affected File | `src/lib/local-vault.ts`, `migrations/0049_dual_security_shield.sql` |
| Test Scenario | Tampered `enc$hv1$...` local envelope read after storage modification; `wipeClientSensitiveState()` invoked on logout; duplicate `security_idempotency_keys` insert attempted for `pay:r123`. |

#### How It Was Fixed
Client storage envelopes are verified with a MAC before unsealing; logout clears all sensitive keys including the local vault secret (`harfaa-local-vault-key`); and `security_idempotency_keys` enforces a primary-key uniqueness constraint on replay keys.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Modified ciphertext passed to `unsealLocalEnvelope()` (`src/lib/local-vault.ts`) | MAC mismatch returns `null` cleanly |
| 2 | `wipeClientSensitiveState()` runs on logout | Sensitive `localStorage` and `sessionStorage` keys deleted; prior sealed envelopes become unreadable |
| 3 | Duplicate key inserted into `security_idempotency_keys` in PGlite (test 8 in `src/lib/dual-shield.test.ts`) | Database rejects replay with unique constraint violation |

#### Conclusion
**Fix Verified** - Tampered client state is rejected, logout leaves no readable profile/session artifacts, and duplicate server idempotency keys fail atomically.
