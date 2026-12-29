// 本文件由 scripts/sync-schema.mjs 从 schema/protocol-v1.schema.json 自动生成，严禁手工修改。
export const PROTOCOL_SCHEMA = {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://tidaltolabs.dev/schemas/agent-protocol/protocol-v1.schema.json",
  "title": "TidaltoLabs Agent Protocol v1 Schema",
  "description": "SSE v1 19 类事件帧、LT 12 态阶段跃迁矩阵与核心枚举/子模型的跨语言单一事实源 Schema。",
  "x-protocolVersion": "1.1.0",
  "x-errorCodes": [
    "UNKNOWN_EVENT_TYPE",
    "MISSING_SEQ",
    "INVALID_JSON_PAYLOAD",
    "INVALID_TRANSITION"
  ],
  "x-isoDateTimePattern": "^(\\d{4})-(\\d{2})-(\\d{2})(?:[T ](\\d{2}):(\\d{2})(?::(\\d{2})(?:\\.(\\d+))?)?(?:Z|([+-])(\\d{2}):?(\\d{2}))?)?$",
  "x-allowedTransitions": {
    "ingress": [
      "route",
      "finalize",
      "failed",
      "cancelled"
    ],
    "route": [
      "reconcile",
      "parked_hitl",
      "finalize",
      "failed",
      "cancelled"
    ],
    "reconcile": [
      "call_llm",
      "synthesis",
      "finalize",
      "failed",
      "cancelled"
    ],
    "call_llm": [
      "act_tools",
      "exit_gate",
      "finalize",
      "failed",
      "cancelled"
    ],
    "act_tools": [
      "reconcile",
      "parked_hitl",
      "synthesis",
      "finalize",
      "failed",
      "cancelled"
    ],
    "exit_gate": [
      "reconcile",
      "synthesis",
      "finalize",
      "failed",
      "cancelled"
    ],
    "synthesis": [
      "finalize",
      "failed",
      "cancelled"
    ],
    "finalize": [
      "done",
      "cancelled",
      "failed",
      "parked_hitl"
    ],
    "done": [],
    "failed": [],
    "cancelled": [],
    "parked_hitl": []
  },
  "$defs": {
    "SseEventType": {
      "type": "string",
      "enum": [
        "run_started",
        "thinking_delta",
        "content_delta",
        "content_reset",
        "context_compacted",
        "step_start",
        "step_retry",
        "step_end",
        "subagent_step",
        "chart",
        "custom_artifact",
        "evidence_table",
        "evidence_meta",
        "hitl_request",
        "async_task_created",
        "async_task_updated",
        "phase_changed",
        "done",
        "error"
      ]
    },
    "TurnPhase": {
      "type": "string",
      "enum": [
        "ingress",
        "route",
        "reconcile",
        "call_llm",
        "act_tools",
        "exit_gate",
        "synthesis",
        "parked_hitl",
        "finalize",
        "done",
        "failed",
        "cancelled"
      ]
    },
    "TerminalTurnPhase": {
      "type": "string",
      "enum": [
        "done",
        "failed",
        "cancelled",
        "parked_hitl"
      ]
    },
    "TaskStatus": {
      "type": "string",
      "x-caseInsensitive": true,
      "enum": [
        "queued",
        "running",
        "succeeded",
        "failed",
        "cancelled",
        "interrupted",
        "expired"
      ]
    },
    "TerminalTaskStatus": {
      "type": "string",
      "enum": [
        "succeeded",
        "failed",
        "cancelled",
        "interrupted",
        "expired"
      ]
    },
    "FinishReason": {
      "type": "string",
      "enum": [
        "stop",
        "max_steps",
        "cancelled",
        "hitl_paused",
        "refused",
        "disambiguation_required",
        "circuit_breaker"
      ]
    },
    "StepEndStatus": {
      "type": "string",
      "enum": [
        "ok",
        "error",
        "cached",
        "blocked",
        "warn"
      ]
    },
    "SubagentStepStatus": {
      "type": "string",
      "enum": [
        "running",
        "ok",
        "error",
        "cached",
        "blocked",
        "warn"
      ]
    },
    "CustomArtifactMode": {
      "type": "string",
      "enum": [
        "replace",
        "merge",
        "append"
      ]
    },
    "HitlKind": {
      "type": "string",
      "enum": [
        "clarification",
        "disambiguation",
        "approval",
        "form"
      ]
    },
    "HitlAction": {
      "type": "string",
      "enum": [
        "confirm",
        "revise",
        "cancel"
      ]
    },
    "HitlFieldType": {
      "type": "string",
      "enum": [
        "text",
        "textarea",
        "number",
        "select",
        "multiselect",
        "boolean",
        "date"
      ]
    },
    "GuardSource": {
      "type": "string",
      "x-caseInsensitive": true,
      "enum": [
        "rule",
        "decision_model",
        "llm_fallback",
        "fail_open"
      ]
    },
    "IsoDateTime": {
      "type": "string",
      "pattern": "^(\\d{4})-(\\d{2})-(\\d{2})(?:[T ](\\d{2}):(\\d{2})(?::(\\d{2})(?:\\.(\\d+))?)?(?:Z|([+-])(\\d{2}):?(\\d{2}))?)?$",
      "x-calendarDateTime": true
    },
    "HitlOption": {
      "type": "object",
      "additionalProperties": true,
      "x-extraPolicy": "ignore",
      "required": [
        "id",
        "label"
      ],
      "properties": {
        "id": {
          "type": "string",
          "minLength": 1
        },
        "label": {
          "type": "string"
        },
        "description": {
          "type": [
            "string",
            "null"
          ],
          "default": null
        },
        "metadata": {
          "type": "object",
          "default": {}
        }
      }
    },
    "HitlFormField": {
      "type": "object",
      "additionalProperties": true,
      "x-extraPolicy": "ignore",
      "required": [
        "name",
        "label"
      ],
      "properties": {
        "name": {
          "type": "string"
        },
        "label": {
          "type": "string"
        },
        "fieldType": {
          "$ref": "#/$defs/HitlFieldType",
          "default": "text"
        },
        "required": {
          "type": "boolean",
          "default": false
        },
        "placeholder": {
          "type": [
            "string",
            "null"
          ],
          "default": null
        },
        "defaultValue": {
          "default": null
        },
        "options": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/HitlOption"
          },
          "default": []
        },
        "allowCustom": {
          "type": "boolean",
          "default": false
        },
        "description": {
          "type": [
            "string",
            "null"
          ],
          "default": null
        },
        "metadata": {
          "type": "object",
          "default": {}
        }
      }
    },
    "DoneUsage": {
      "type": "object",
      "additionalProperties": true,
      "x-extraPolicy": "allow",
      "properties": {
        "promptTokens": {
          "type": "integer",
          "minimum": 0
        },
        "completionTokens": {
          "type": "integer",
          "minimum": 0
        },
        "totalTokens": {
          "type": "integer",
          "minimum": 0
        },
        "cachedTokens": {
          "type": "integer",
          "minimum": 0
        },
        "reasoningTokens": {
          "type": "integer",
          "minimum": 0
        },
        "cacheHitPct": {
          "type": [
            "number",
            "null"
          ],
          "minimum": 0
        }
      }
    },
    "ArtifactRef": {
      "type": "object",
      "additionalProperties": true,
      "x-extraPolicy": "ignore",
      "required": [
        "artifactUid",
        "filename",
        "mimeType",
        "sizeBytes",
        "storageKey"
      ],
      "properties": {
        "artifactUid": {
          "type": "string"
        },
        "filename": {
          "type": "string"
        },
        "mimeType": {
          "type": "string"
        },
        "sizeBytes": {
          "type": "integer",
          "minimum": 0
        },
        "storageKey": {
          "type": "string"
        },
        "expiresAt": {
          "anyOf": [
            {
              "$ref": "#/$defs/IsoDateTime"
            },
            {
              "type": "null"
            }
          ],
          "default": null
        },
        "downloadUrl": {
          "type": [
            "string",
            "null"
          ],
          "default": null
        }
      }
    },
    "events": {
      "run_started": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "runId",
          "conversationUid",
          "mode"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "runId": {
            "type": "string",
            "minLength": 1
          },
          "conversationUid": {
            "type": "string",
            "minLength": 1
          },
          "mode": {
            "type": "string",
            "minLength": 1
          },
          "resumedFromSeq": {
            "type": [
              "integer",
              "null"
            ],
            "minimum": 0,
            "default": null
          },
          "runtimeKey": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "checkpointId": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "checkpointSha": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          }
        }
      },
      "thinking_delta": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "delta"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "delta": {
            "type": "string"
          },
          "stepId": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "elapsedMs": {
            "type": [
              "integer",
              "null"
            ],
            "minimum": 0,
            "default": null
          },
          "done": {
            "type": "boolean",
            "default": false
          },
          "signature": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          }
        }
      },
      "content_delta": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "delta"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "delta": {
            "type": "string"
          }
        }
      },
      "content_reset": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "reason": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          }
        }
      },
      "context_compacted": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "beforeTokens",
          "afterTokens"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "beforeTokens": {
            "type": "integer",
            "minimum": 0
          },
          "afterTokens": {
            "type": "integer",
            "minimum": 0
          },
          "keptMessages": {
            "type": "integer",
            "minimum": 0,
            "default": 0
          }
        }
      },
      "step_start": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "stepId",
          "toolName",
          "title"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "stepId": {
            "type": "string",
            "minLength": 1
          },
          "toolName": {
            "type": "string",
            "minLength": 1
          },
          "title": {
            "type": "string",
            "minLength": 1
          },
          "stage": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "stepIndex": {
            "type": [
              "integer",
              "null"
            ],
            "minimum": 0,
            "default": null
          },
          "phase": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "category": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "toolCallId": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "argsSummary": {
            "type": [
              "object",
              "null"
            ],
            "default": null
          },
          "parentStepId": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "subagentId": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "subagentTitle": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "hidden": {
            "type": "boolean",
            "default": false
          },
          "isMeta": {
            "type": "boolean",
            "default": false
          }
        }
      },
      "step_retry": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "stepId",
          "attempt",
          "maxAttempts",
          "reasonCode"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "stepId": {
            "type": "string",
            "minLength": 1
          },
          "attempt": {
            "type": "integer",
            "minimum": 1
          },
          "maxAttempts": {
            "type": "integer",
            "minimum": 1
          },
          "reasonCode": {
            "type": "string",
            "minLength": 1
          },
          "reasonText": {
            "type": "string",
            "default": ""
          },
          "fixHint": {
            "type": "string",
            "default": ""
          }
        }
      },
      "step_end": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "stepId",
          "status",
          "latencyMs"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "stepId": {
            "type": "string",
            "minLength": 1
          },
          "status": {
            "$ref": "#/$defs/StepEndStatus"
          },
          "latencyMs": {
            "type": "integer",
            "minimum": 0
          },
          "summary": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "errorCode": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "ok": {
            "type": [
              "boolean",
              "null"
            ],
            "default": null
          },
          "toolCallId": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "resultSummary": {
            "type": [
              "object",
              "null"
            ],
            "default": null
          },
          "masked": {
            "type": "boolean",
            "default": false
          },
          "parentStepId": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "subagentId": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "subagentTitle": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          }
        }
      },
      "subagent_step": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "parentStepId",
          "subagentId",
          "subagentTitle",
          "stepId",
          "status",
          "title"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "parentStepId": {
            "type": "string",
            "minLength": 1
          },
          "subagentId": {
            "type": "string",
            "minLength": 1
          },
          "subagentTitle": {
            "type": "string",
            "minLength": 1
          },
          "stepId": {
            "type": "string",
            "minLength": 1
          },
          "status": {
            "$ref": "#/$defs/SubagentStepStatus"
          },
          "title": {
            "type": "string",
            "minLength": 1
          },
          "stepIndex": {
            "type": [
              "integer",
              "null"
            ],
            "minimum": 0,
            "default": null
          },
          "phase": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "category": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "summary": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "toolName": {
            "type": [
              "string",
              "null"
            ],
            "minLength": 1,
            "default": null
          },
          "latencyMs": {
            "type": [
              "integer",
              "null"
            ],
            "minimum": 0,
            "default": null
          },
          "ok": {
            "type": [
              "boolean",
              "null"
            ],
            "default": null
          },
          "errorCode": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "argsSummary": {
            "type": [
              "object",
              "null"
            ],
            "default": null
          },
          "resultSummary": {
            "type": [
              "object",
              "null"
            ],
            "default": null
          }
        }
      },
      "chart": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "chartId",
          "chartType",
          "title"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "chartId": {
            "type": "string",
            "minLength": 1
          },
          "chartType": {
            "type": "string",
            "minLength": 1
          },
          "title": {
            "type": "string"
          },
          "option": {
            "type": "object",
            "default": {}
          },
          "diagramCode": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          }
        }
      },
      "custom_artifact": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "artifactId",
          "artifactType"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "artifactId": {
            "type": "string",
            "minLength": 1
          },
          "artifactType": {
            "type": "string",
            "minLength": 1
          },
          "title": {
            "type": "string",
            "default": ""
          },
          "mode": {
            "$ref": "#/$defs/CustomArtifactMode",
            "default": "replace"
          },
          "data": {
            "type": "object",
            "default": {}
          },
          "schemaVersion": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "metadata": {
            "type": "object",
            "default": {}
          }
        }
      },
      "evidence_table": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "tableId",
          "title",
          "columns",
          "rows",
          "totalRows"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "tableId": {
            "type": "string",
            "minLength": 1
          },
          "title": {
            "type": "string"
          },
          "columns": {
            "type": "array",
            "items": {
              "type": "string"
            }
          },
          "rows": {
            "type": "array",
            "items": {
              "type": [
                "object",
                "array"
              ]
            }
          },
          "totalRows": {
            "type": "integer",
            "minimum": 0
          },
          "truncated": {
            "type": "boolean",
            "default": false
          },
          "maskedColumns": {
            "type": "array",
            "items": {
              "type": "string"
            },
            "default": []
          },
          "metadata": {
            "type": "object",
            "default": {}
          }
        }
      },
      "evidence_meta": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "citations": {
            "type": "array",
            "items": {
              "type": "object"
            },
            "default": []
          },
          "metadata": {
            "type": "object",
            "default": {}
          }
        }
      },
      "hitl_request": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "requestId",
          "kind",
          "prompt"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "requestId": {
            "type": "string",
            "minLength": 1
          },
          "kind": {
            "$ref": "#/$defs/HitlKind"
          },
          "prompt": {
            "type": "string"
          },
          "entityType": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "options": {
            "type": "array",
            "items": {
              "$ref": "#/$defs/HitlOption"
            },
            "default": []
          },
          "multiSelect": {
            "type": "boolean",
            "default": false
          },
          "fields": {
            "type": "array",
            "items": {
              "$ref": "#/$defs/HitlFormField"
            },
            "default": []
          },
          "initialValues": {
            "type": "object",
            "default": {}
          },
          "submitLabel": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "allowCustomInput": {
            "type": "boolean",
            "default": true
          },
          "customInputLabel": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "customInputPlaceholder": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "metadata": {
            "type": "object",
            "default": {}
          }
        }
      },
      "async_task_created": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "taskUid",
          "taskType",
          "title",
          "status"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "taskUid": {
            "type": "string",
            "minLength": 1
          },
          "taskType": {
            "type": "string",
            "minLength": 1
          },
          "title": {
            "type": "string"
          },
          "status": {
            "$ref": "#/$defs/TaskStatus"
          },
          "summaryPayload": {
            "type": "object",
            "default": {}
          }
        }
      },
      "async_task_updated": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "taskUid",
          "status"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "taskUid": {
            "type": "string",
            "minLength": 1
          },
          "status": {
            "$ref": "#/$defs/TaskStatus"
          },
          "stage": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "progressPct": {
            "type": [
              "integer",
              "null"
            ],
            "minimum": 0,
            "maximum": 100,
            "default": null
          },
          "artifact": {
            "anyOf": [
              {
                "$ref": "#/$defs/ArtifactRef"
              },
              {
                "type": "null"
              }
            ],
            "default": null
          },
          "errorMessage": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          }
        }
      },
      "phase_changed": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "fromPhase",
          "toPhase"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "fromPhase": {
            "$ref": "#/$defs/TurnPhase"
          },
          "toPhase": {
            "$ref": "#/$defs/TurnPhase"
          },
          "step": {
            "type": "integer",
            "minimum": 0,
            "default": 0
          },
          "reason": {
            "type": "string",
            "default": ""
          },
          "isSubagent": {
            "type": "boolean",
            "default": false
          },
          "subagentId": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "timestampMs": {
            "type": [
              "integer",
              "null"
            ],
            "minimum": 0,
            "default": null
          },
          "metadata": {
            "type": "object",
            "default": {}
          }
        }
      },
      "done": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "finishReason"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "finishReason": {
            "$ref": "#/$defs/FinishReason"
          },
          "reasonDetail": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "usage": {
            "$ref": "#/$defs/DoneUsage",
            "default": {}
          },
          "telemetry": {
            "type": [
              "object",
              "null"
            ],
            "default": null
          },
          "totalMs": {
            "type": [
              "integer",
              "null"
            ],
            "minimum": 0,
            "default": null
          },
          "totalSteps": {
            "type": [
              "integer",
              "null"
            ],
            "minimum": 0,
            "default": null
          },
          "auditId": {
            "type": [
              "integer",
              "null"
            ],
            "minimum": 0,
            "default": null
          },
          "runtimeKey": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "checkpointId": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          },
          "checkpointSha": {
            "type": [
              "string",
              "null"
            ],
            "default": null
          }
        }
      },
      "error": {
        "type": "object",
        "additionalProperties": true,
        "x-extraPolicy": "allow",
        "required": [
          "seq",
          "errorCode",
          "message"
        ],
        "properties": {
          "seq": {
            "type": "integer",
            "minimum": 1
          },
          "errorCode": {
            "type": "string",
            "minLength": 1
          },
          "message": {
            "type": "string"
          },
          "retryable": {
            "type": "boolean",
            "default": false
          }
        }
      }
    }
  }
} as const;
