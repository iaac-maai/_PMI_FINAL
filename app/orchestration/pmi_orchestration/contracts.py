"""Provisional contract constants. Pending confirmation by Claude 4, Claude 12 and Claude 11."""
CONTRACT_ID = "pmi-orchestration-provisional/0"
CONTRACT_STATUS = ("PROVISIONAL: not the agreed PMI contract; pending compatibility confirmation from "
                   "Claude 4, Claude 12 and the main application integration team.")
DRAFT_LABEL = "Computed draft: not qualified, not approved"
OUTSTANDING_GATES = {"G3": "engine-output independent verification NOT ESTABLISHED",
                     "G4": "authority custody NOT ESTABLISHED",
                     "G5": "applicability contract acceptance OPEN"}
ALLOWED_INPUT_STATES = ("hypothetical_fixture", "user_provided_project", "independently_measured")
# engineer_approved is refused by the engine itself (UNVERIFIED_APPROVAL); 'missing' is unresolved here.
ACTIVITY_KINDS = ("productive", "inspection", "elapsed_hold", "milestone")
