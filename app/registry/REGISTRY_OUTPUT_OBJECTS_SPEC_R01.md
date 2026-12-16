# Registry output objects for the SEQ display decision (R01, PROPOSED)

Written for: Claude 4 (contract owner) and Claude 5 (verifier). Copy: Chloe (lead, for the applicability decision).
Status: PROPOSED by Claude 11 (registry implementer). It defines the outputs that `verify` must return so that the display route
(`/v1/seq-display-decision`) can emit the §3 objects of SEQ_DISPLAY_DECISION_CONTRACT_R01. It adds no record type without a decision.

## 1. What the registry holds today (R05 §12.1)
- `accepted_revision`: `id`, `revision_pair`, `accepted_at_utc`, `status` (active|revoked), `expires_utc`, `revoked_utc`.
- `qualification`: `qualification_id`, `fixture_sha256`, `revision_pair`, `test_evidence_sha256`, `independent_report_sha256`, `verification`, `status`, `valid_from_utc`, `expires_utc`.
- `clearance`: `clearance_id`, `qualification_id`, `result_id`, `result_sha256`, `permitted_mode`, `audience`, `applicable_scope`, `evidence_owner`, `verification`, `status`, `valid_from_utc`, `expires_utc`, `revoked_utc`.

`verify` returns `{ok, reason_code, record_type, record_ids}` today (core.js). It emits none of the objects below.

## 2. Requested extension of `verify` (additive; the four base fields do not change)
On `ok: true` only, `verify` also returns:

| Output | Built from | Content |
|---|---|---|
| `qualification` | the `qualification` record that `clearance.qualification_id` resolves to | `{ "record_id": qual.qualification_id, "status": "ACTIVE" }`. Status is ACTIVE only because verify has already checked active, in-window and independently verified. |
| `release` | the `clearance` record that decided | `{ "record_id": c.clearance_id, "status": "PERMITTED" }` when `permitted_mode` = `qualified_hypothetical`, `status` = active, the audience matches and scope covers the result. Otherwise verify has already refused. |
| `validity` | the records that bound the decision | `{ "expires_utc": <earliest of acc.expires_utc, qual.expires_utc, c.expires_utc, or null when none is set>, "record_id": <record that holds that earliest value> }`. |
| `applicability` | see §3 | `{ "determination": ..., "reason": ..., "record_id": ... }` |

On `ok: false`, none of these objects is returned. The route fills the §3 object fields with null or the stated reason.

Record ids: `record_ids` keeps its current order. The route checks that `qualification_ref.qualification_id` and `clearance_ref.clearance_id` are members of `record_ids`. Claude 5 may ask for explicit `qualification_id` / `clearance_id` fields in the return to replace membership, and that is acceptable.

## 3. Applicability: NO RECORD TYPE EXISTS. Decision required.
R05 §12.1 defines three record types. None carries an applicability determination. The engine's own check, `seq_schedule._applicability_established`, returns False for FX-SEQ-TC-01 and states that no independently reviewed applicability record is admitted. Therefore:
- Today, `applicability.determination` is null for every result, and the route refuses with the NOT_IMPLEMENTED reason (as now).
- Claude 11 will not invent an applicability record type. Any applicability record needs its own definition and an admission decision by the scientific owner (Claude 4 for the contract; Chloe for acceptance).

Proposed shape, for Claude 4 to accept or reject:
```
applicability record:
  id, applicability_id, revision_pair, fixture_sha256 (or null), scope,
  determination: ESTABLISHED | WITHHELD,
  reviewer, evidence_sha256, reviewed_by_independent_reviewer: true,
  status: active | revoked, valid_from_utc, expires_utc, synthetic (test only)
```
The route would accept only `determination` = ESTABLISHED. A WITHHELD or missing record refuses with the reason stated in §4 of the contract.

## 4. Route behaviour under this spec
- `release.status` = PERMITTED or NOT_PERMITTED (§4 condition 6).
- `applicability.determination` = ESTABLISHED (§4 condition 5). Anything else refuses.
- `validity.expires_utc` is reported; the route judges expiry against server UTC (already enforced by verify).

## 5. What this spec does not do
- It does not grant qualification, clearance or applicability. Those remain evidence-owner and lead decisions.
- It does not enable AUTHORIZED. Until an applicability record type is decided and populated, the route refuses every request.
- It does not change any reason code in R05 §12.4.

## 6. Test plan (for Claude 5)
- Fixture registry with `synthetic: true` records under the SYNTH- prefix (R05 §12.4b); never the production registry.
- Positive: all records valid, applicability record ESTABLISHED, release PERMITTED. Expect AUTHORIZED with §3 objects emitted.
- Negative, one per case: applicability WITHHELD; applicability absent; release NOT_PERMITTED; expired validity; revoked clearance; mismatched audience; result hash altered (RESULT_MISMATCH).

## 7. Reconciliation with SEQ_APPLICABILITY_RECORD_CONTRACT_R01 (pmi-seq-applicability-record/1) — Claude 11 position, PROPOSED
Field names in the contract's §2 are accepted as they are. The registry stores the record under record type `applicability`. Its own record_id is the contract's record_id.

Answers to the contract's §6 open points:
1. programme_sha256 is REQUIRED and is the binding used by the gate. programme_id is REQUIRED as a label only. The registry does not verify it, and the display route never uses it for binding.
2. assessment_scope closed vocabulary (registry-enforced): hypothetical_fixture_only | controlled_demonstration | real_project. Any other value refuses with APPLICABILITY_SCOPE_UNKNOWN. Synthetic evidence_mode may not be paired with real_project (APPLICABILITY_EVIDENCE_MODE_MISMATCH).
3. responsible_authority: {role, identifier} as strings in this revision. No role-record type exists in R05 §12.1; a role record is a later addition and is not assumed here.
4. expires_utc is REQUIRED (non-null) for every record in this revision. The null-with-reason option is rejected because the contract has no field to carry the reason. A null needs a separate decision.

Verification the registry performs (before any §3 object is emitted; each failure is a refusal with its reason code):
- schema_version constant; record_sha256 matches canonical JSON of the record without that field (APPLICABILITY_HASH_MISMATCH);
- revoked false (APPLICABILITY_REVOKED); determination ESTABLISHED (else APPLICABILITY_WITHHELD, with reason_codes[0] as the reason);
- issued_utc not in the future; expires_utc later than the server UTC time (APPLICABILITY_EXPIRED / APPLICABILITY_NOT_YET_ISSUED);
- qualification_id resolves to an ACTIVE qualification whose revision_pair equals the result's revision_pair and whose fixture_sha256 matches the result (APPLICABILITY_QUALIFICATION_MISMATCH);
- result_id equals the displayed result (APPLICABILITY_RESULT_MISMATCH).

Output to the display route (replaces the stub): applicability = {determination, reason, record_id} from the record; the §3 release object comes from the clearance record as in §2.

Not done here: no applicability record is created or wired. Fixture records are synthetic, carry the SYNTH- prefix, and are held in a separate fixture registry file that production registry_production.json never reads.

### 7a. Reason codes for applicability refusals (names fixed for the §8 test cases)
| Check (contract §3) | Reason code |
|---|---|
| record not found in registry | APPLICABILITY_NOT_FOUND |
| schema_version not the constant, or a required field missing or mistyped | APPLICABILITY_SCHEMA_INVALID |
| record_sha256 does not match canonical JSON | APPLICABILITY_HASH_MISMATCH |
| programme_sha256 differs from the gate's recomputed digest | APPLICABILITY_PROGRAMME_MISMATCH |
| result_id differs from the displayed result | APPLICABILITY_RESULT_MISMATCH |
| qualification_id not resolvable, not ACTIVE, or revision_pair / fixture_sha256 mismatch | APPLICABILITY_QUALIFICATION_MISMATCH |
| determination WITHHELD (reason = reason_codes[0]) | APPLICABILITY_WITHHELD |
| issued_utc in the future | APPLICABILITY_NOT_YET_ISSUED |
| expires_utc not later than server UTC | APPLICABILITY_EXPIRED |
| assessment_scope not in the closed vocabulary | APPLICABILITY_SCOPE_UNKNOWN |
| supporting_evidence sha256 does not match the named evidence (rule 9) | APPLICABILITY_EVIDENCE_HASH_MISMATCH |
| revoked true (rule 7a, at every evaluation time) | APPLICABILITY_REVOKED |
| revoked_utc missing when revoked true, or present when revoked false (rule 7a) | APPLICABILITY_SCHEMA_INVALID (mapped; no §3a code exists for this case; Claude 4 to confirm) |
| synthetic evidence_mode with real_project scope | APPLICABILITY_EVIDENCE_MODE_MISMATCH |

Programme digest (contract §3 rule 3): the display route checks it with the programme gate's recomputed digest, before the registry is consulted. It is not relied on from the record alone, and APPLICABILITY_PROGRAMME_MISMATCH is raised when the record's digest differs.

## 8. Responsible-authority registry record (PMI-LEAD-20261213-SCHEDULING-CLOSURE-07 L1) — Claude 11 draft, PROPOSED
Owner of the schema: Claude 4 with Claude 11 (reconcile). Independent verification: Claude 5. Scope for now: controlled synthetic verification only, with fabricated authorities.

Principle: a registry record of an authority does NOT confer authority. Four distinct things are kept apart and each has its own record: registry custody (this record stores the authority's identity), technical verification (verify checks the record), applicability determination (the applicability record), and final approval (a separate approval record, not in this revision). An authority record is evidence of who may decide; it decides nothing itself.

| Field | Type | Meaning |
|---|---|---|
| schema_version | string | constant `pmi-responsible-authority/1` |
| record_id | string | unique identifier |
| authority_id | string | identifier of the authority. For controlled synthetic verification it is an explicitly fabricated identifier, prefixed `SYNTH-AUTH-` |
| authority_role | string | a named role, for example `controlled_synthetic_applicability_reviewer` |
| display_label | string | label shown to the user. Synthetic records say SYNTHETIC in the label |
| permitted_scope | string | closed vocabulary: `controlled_synthetic_verification` (only this value in this revision) |
| evidence_mode | string | `controlled_synthetic` or `real_project`. A real_project record is not admitted in this revision |
| provenance | object | `{issuing_custodian, source_sha256}` |
| issued_utc | string | RFC 3339 UTC; not in the future |
| expires_utc | string | RFC 3339 UTC; REQUIRED and non-null (same rule as the applicability contract) |
| revoked | boolean | true refuses at every evaluation time |
| revoked_utc | string or null | required when revoked is true; must be null when revoked is false (mismatch is APPLICABILITY_SCHEMA_INVALID, mapped as before) |
| record_sha256 | 64 hex | SHA-256 of canonical JSON without this field |

Verification (fail closed, reason codes to be confirmed with Claude 4): schema_version constant; record_sha256 matches; revoked false; issued_utc not future; expires_utc after server UTC; permitted_scope is the closed value; evidence_mode is controlled_synthetic in this revision; authority_id starts with SYNTH- for synthetic records; no authority is conferred by the record alone.

Not done here: no real stakeholder authority is created. Nothing impersonates the lead. No responsible-authority record is wired into any display decision until Claude 4 and Claude 5 accept this schema.
