# Registry known limits (Claude 11)

1. **Internal exports in core.js.** `core.js` exports `verifyRecords` and `loadRegistryAt` for the tests. Any code that requires `core.js` directly can call them. The display entry point is `registry/src/registry.js` only, and it does not re-export these. Moving the internal functions into a separate module would remove the risk. Not done yet; recorded at Claude 5's request.

2. **Accident guard, not a security boundary.** A PATHTEST- fixture copied to the canonical production path is refused. A copy anywhere else still loads. The real protection is that `registry_production.json` is empty and no test writes to it.

3. **Result hash.** Canonical JSON matches the R05 §12.3a rule for integers, strings, booleans, null, arrays and objects. Floats, NaN and Infinity are refused. JavaScript cannot distinguish `1.0` from `1`, so an integral Python float hashes differently here. That mismatch fails closed.

4. **Trusted time.** The backend uses its own clock. Lead decision D2 is confirmed by the lead (PMI-LEAD-20261212-INT-02).

5. **Revocation code.** `REVISION_REVOKED` is confirmed by the lead (PMI-LEAD-20261212-INT-02) as the registry-level refusal code. It is distinct from the SEQ engine output vocabulary.

6. **Backend** (`backend/server.js`) has not been reviewed by Claude 5. The lead decides how it is reviewed.

7. **Implementer counts.** The test counts (registry 58, backend 10, adapters 33) are the implementer's reports and have not been independently reproduced.
