"""PMI Information Intelligence - deterministic, rule-based translation of supported BIM revision
information into traceable *potential* construction consequences.

No machine learning. No numerical time/cost/carbon inference. Rule-derived output is never an approval.
"""
from .contracts import INPUT_SCHEMA_VERSION, OUTPUT_SCHEMA_VERSION, MODULE_VERSION, InputValidationError
from .engine import assess

__all__ = ["assess", "InputValidationError", "INPUT_SCHEMA_VERSION", "OUTPUT_SCHEMA_VERSION", "MODULE_VERSION"]
