/* eslint-disable unicorn/no-thenable -- JSON Schema uses then as a keyword. */
// Generated from plan/stage-a/nfc-openapi.json; run scripts/generate-nfc-contract.py.
export const schemas = {
  TaskStatus: {
    type: 'string',
    enum: [
      'QUEUED',
      'ASSIGNED',
      'RECEIVED',
      'WAITING_TAG',
      'PRECHECK',
      'WRITING',
      'VERIFYING',
      'SUCCEEDED',
      'FAILED',
      'CANCELLED',
      'EXPIRED',
      'UNKNOWN_RESULT',
    ],
  },
  TerminalPhase: {
    type: 'string',
    enum: [
      'STOPPED',
      'IDLE',
      'READ_ONLY',
      'WAITING_TAG',
      'PRECHECK',
      'WRITING',
      'VERIFYING',
      'WAITING_REMOVAL',
      'PAUSED',
      'RECONCILING',
    ],
  },
  WritePolicy: { type: 'string', enum: ['EMPTY_ONLY', 'OVERWRITE'] },
  Error: {
    type: 'object',
    properties: {
      code: { type: 'string', maxLength: 64 },
      message: { type: 'string' },
      data: { type: 'null' },
      trace_id: { type: 'string' },
    },
    required: ['code', 'message', 'data', 'trace_id'],
    additionalProperties: false,
  },
  Ack: {
    type: 'object',
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      serverTime: { type: 'string', format: 'date-time' },
      version: { type: 'integer', minimum: 0 },
    },
    required: ['requestId', 'serverTime', 'version'],
    additionalProperties: false,
  },
  DeviceInfo: {
    type: 'object',
    properties: {
      manufacturer: { type: 'string', maxLength: 80 },
      model: { type: 'string', maxLength: 80 },
      osVersion: { type: 'string', maxLength: 120 },
      sdkInt: { type: 'integer', minimum: 1 },
      appVersion: { type: 'string', maxLength: 40 },
      nfcSupported: { type: 'boolean' },
    },
    required: [
      'manufacturer',
      'model',
      'osVersion',
      'sdkInt',
      'appVersion',
      'nfcSupported',
    ],
    additionalProperties: false,
  },
  PairStart: {
    type: 'object',
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      deviceInfo: { $ref: '#/components/schemas/DeviceInfo' },
    },
    required: ['requestId', 'deviceInfo'],
    additionalProperties: false,
  },
  PairSession: {
    type: 'object',
    properties: {
      sessionId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      pairCode: { type: 'string', pattern: '^[0-9]{8}$' },
      sessionSecret: {
        type: 'string',
        minLength: 43,
        maxLength: 43,
        pattern: '^[A-Za-z0-9_-]{43}$',
        description: '一次性会话秘密，仅手机保存；禁止写日志或放二维码。',
      },
      expiresAt: { type: 'string', format: 'date-time' },
      serverTime: { type: 'string', format: 'date-time' },
    },
    required: [
      'sessionId',
      'pairCode',
      'sessionSecret',
      'expiresAt',
      'serverTime',
    ],
    additionalProperties: false,
  },
  PairConfirm: {
    type: 'object',
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      pairCode: { type: 'string', pattern: '^[0-9]{8}$' },
      merchantId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      storeIds: {
        type: 'array',
        items: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          pattern: '^[A-Za-z0-9_-]+$',
        },
        minItems: 1,
        maxItems: 100,
        uniqueItems: true,
      },
      terminalName: { type: 'string', minLength: 1, maxLength: 80 },
    },
    required: [
      'requestId',
      'pairCode',
      'merchantId',
      'storeIds',
      'terminalName',
    ],
    additionalProperties: false,
  },
  PairComplete: {
    type: 'object',
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      sessionId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      sessionSecret: {
        type: 'string',
        minLength: 43,
        maxLength: 43,
        pattern: '^[A-Za-z0-9_-]{43}$',
        writeOnly: true,
      },
      terminalToken: {
        type: 'string',
        minLength: 43,
        maxLength: 43,
        pattern: '^[A-Za-z0-9_-]{43}$',
        writeOnly: true,
      },
    },
    required: ['requestId', 'sessionId', 'sessionSecret', 'terminalToken'],
    additionalProperties: false,
  },
  Terminal: {
    type: 'object',
    properties: {
      id: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      merchantId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      storeIds: {
        type: 'array',
        items: {
          type: 'string',
          minLength: 1,
          maxLength: 64,
          pattern: '^[A-Za-z0-9_-]+$',
        },
      },
      name: { type: 'string' },
      phase: { $ref: '#/components/schemas/TerminalPhase' },
      online: { type: 'boolean' },
      nfcEnabled: { type: 'boolean' },
      foreground: { type: 'boolean' },
      sessionEnabled: { type: 'boolean' },
      revoked: { type: 'boolean' },
      version: { type: 'integer', minimum: 0 },
      lastHeartbeatAt: {
        anyOf: [{ type: 'string', format: 'date-time' }, { type: 'null' }],
      },
      deviceInfo: { $ref: '#/components/schemas/DeviceInfo' },
    },
    required: [
      'id',
      'merchantId',
      'storeIds',
      'name',
      'phase',
      'online',
      'nfcEnabled',
      'foreground',
      'sessionEnabled',
      'revoked',
      'version',
      'lastHeartbeatAt',
      'deviceInfo',
    ],
    additionalProperties: false,
  },
  Binding: {
    type: 'object',
    properties: {
      terminal: { $ref: '#/components/schemas/Terminal' },
      credentialExpiresAt: { type: 'string', format: 'date-time' },
      serverTime: { type: 'string', format: 'date-time' },
    },
    required: ['terminal', 'credentialExpiresAt', 'serverTime'],
    additionalProperties: false,
  },
  Rotate: {
    type: 'object',
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      newTerminalToken: {
        type: 'string',
        minLength: 43,
        maxLength: 43,
        pattern: '^[A-Za-z0-9_-]{43}$',
        writeOnly: true,
      },
    },
    required: ['requestId', 'newTerminalToken'],
    additionalProperties: false,
  },
  ReasonAction: {
    type: 'object',
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      expectedVersion: { type: 'integer', minimum: 0 },
      reason: { type: 'string', minLength: 1, maxLength: 500 },
    },
    required: ['requestId', 'expectedVersion', 'reason'],
    additionalProperties: false,
  },
  EmptyAction: {
    type: 'object',
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      expectedVersion: { type: 'integer', minimum: 0 },
    },
    required: ['requestId', 'expectedVersion'],
    additionalProperties: false,
  },
  TaskInput: {
    type: 'object',
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      merchantId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      storeId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      terminalId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      entryId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      targetUrl: {
        type: 'string',
        format: 'uri',
        pattern: '^https://[^\\s]+$',
        maxLength: 2048,
      },
      writePolicy: { $ref: '#/components/schemas/WritePolicy' },
      overwriteReason: { type: 'string', minLength: 1, maxLength: 500 },
      expiresAt: { type: 'string', format: 'date-time' },
    },
    required: [
      'requestId',
      'merchantId',
      'storeId',
      'terminalId',
      'writePolicy',
      'expiresAt',
    ],
    additionalProperties: false,
    oneOf: [
      { required: ['entryId'], not: { required: ['targetUrl'] } },
      { required: ['targetUrl'], not: { required: ['entryId'] } },
    ],
    allOf: [
      {
        if: {
          properties: { writePolicy: { const: 'OVERWRITE' } },
          required: ['writePolicy'],
        },
        then: { required: ['overwriteReason'] },
      },
    ],
  },
  Task: {
    type: 'object',
    properties: {
      id: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      merchantId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      storeId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      terminalId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      entryId: {
        anyOf: [
          {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          { type: 'null' },
        ],
      },
      batchId: {
        anyOf: [
          {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          { type: 'null' },
        ],
      },
      sequence: { type: 'integer', minimum: 0 },
      targetUrl: {
        type: 'string',
        format: 'uri',
        pattern: '^https://[^\\s]+$',
        maxLength: 2048,
      },
      targetDigest: { type: 'string', pattern: '^[a-f0-9]{64}$' },
      writePolicy: { $ref: '#/components/schemas/WritePolicy' },
      status: { $ref: '#/components/schemas/TaskStatus' },
      version: { type: 'integer', minimum: 0 },
      cancelRequested: { type: 'boolean' },
      writeAuthorized: { type: 'boolean' },
      slotHeld: { type: 'boolean' },
      currentAttemptId: {
        anyOf: [
          {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          { type: 'null' },
        ],
      },
      expiresAt: { type: 'string', format: 'date-time' },
      createdAt: { type: 'string', format: 'date-time' },
    },
    required: [
      'id',
      'merchantId',
      'storeId',
      'terminalId',
      'entryId',
      'batchId',
      'sequence',
      'targetUrl',
      'targetDigest',
      'writePolicy',
      'status',
      'version',
      'cancelRequested',
      'writeAuthorized',
      'slotHeld',
      'currentAttemptId',
      'expiresAt',
      'createdAt',
    ],
    additionalProperties: false,
  },
  Batch: {
    type: 'object',
    properties: {
      id: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      merchantId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      storeId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      terminalId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      status: {
        type: 'string',
        enum: ['QUEUED', 'RUNNING', 'PAUSED', 'COMPLETED', 'CANCELLED'],
      },
      total: { type: 'integer', minimum: 0 },
      succeeded: { type: 'integer', minimum: 0 },
      failed: { type: 'integer', minimum: 0 },
      unknown: { type: 'integer', minimum: 0 },
      cancelled: { type: 'integer', minimum: 0 },
      pending: { type: 'integer', minimum: 0 },
      version: { type: 'integer', minimum: 0 },
    },
    required: [
      'id',
      'merchantId',
      'storeId',
      'terminalId',
      'status',
      'total',
      'succeeded',
      'failed',
      'unknown',
      'cancelled',
      'pending',
      'version',
    ],
    additionalProperties: false,
  },
  ImportMetadata: {
    type: 'object',
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      merchantId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      storeId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      terminalId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      writePolicy: { $ref: '#/components/schemas/WritePolicy' },
      overwriteReason: { type: 'string', minLength: 1, maxLength: 500 },
      expiresAt: { type: 'string', format: 'date-time' },
    },
    required: [
      'requestId',
      'merchantId',
      'storeId',
      'terminalId',
      'writePolicy',
      'expiresAt',
    ],
    additionalProperties: false,
    allOf: [
      {
        if: { properties: { writePolicy: { const: 'OVERWRITE' } } },
        then: { required: ['overwriteReason'] },
      },
    ],
  },
  ImportPreview: {
    type: 'object',
    properties: {
      validationId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      previewHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
      expiresAt: { type: 'string', format: 'date-time' },
      totalRows: { type: 'integer', minimum: 0 },
      validRows: { type: 'integer', minimum: 0 },
      rows: {
        type: 'array',
        maxItems: 50,
        items: {
          type: 'object',
          properties: {
            sequence: { type: 'integer', minimum: 0 },
            targetUrl: { type: 'string', maxLength: 2048 },
          },
          required: ['sequence', 'targetUrl'],
          additionalProperties: false,
        },
      },
      errors: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            row: { type: 'integer', minimum: 0 },
            code: { type: 'string' },
            message: { type: 'string' },
          },
          required: ['row', 'code', 'message'],
          additionalProperties: false,
        },
      },
      warnings: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            row: { type: 'integer', minimum: 0 },
            code: { type: 'string' },
            message: { type: 'string' },
          },
          required: ['row', 'code', 'message'],
          additionalProperties: false,
        },
      },
    },
    required: [
      'validationId',
      'previewHash',
      'expiresAt',
      'totalRows',
      'validRows',
      'errors',
      'warnings',
    ],
    additionalProperties: false,
  },
  BatchConfirm: {
    type: 'object',
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      validationId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      previewHash: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    },
    required: ['requestId', 'validationId', 'previewHash'],
    additionalProperties: false,
  },
  TagObservation: {
    type: 'object',
    properties: {
      sampleLabel: { type: 'string', maxLength: 64 },
      techList: { type: 'array', items: { type: 'string' }, maxItems: 16 },
      uid: { anyOf: [{ type: 'string', maxLength: 80 }, { type: 'null' }] },
      ndefType: {
        anyOf: [{ type: 'string', maxLength: 80 }, { type: 'null' }],
      },
      maxSizeBytes: {
        anyOf: [{ type: 'integer', minimum: 0 }, { type: 'null' }],
      },
      writable: { anyOf: [{ type: 'boolean' }, { type: 'null' }] },
      readOutcome: { type: 'string', enum: ['OK', 'FAILED', 'NOT_NDEF'] },
      existingContent: {
        type: 'string',
        enum: ['EMPTY', 'NONEMPTY', 'UNKNOWN'],
      },
      recordCount: {
        anyOf: [{ type: 'integer', minimum: 0 }, { type: 'null' }],
      },
    },
    required: [
      'sampleLabel',
      'techList',
      'uid',
      'ndefType',
      'maxSizeBytes',
      'writable',
      'readOutcome',
      'existingContent',
      'recordCount',
    ],
    additionalProperties: false,
  },
  DetectionReport: {
    type: 'object',
    properties: {
      purpose: { type: 'string', enum: ['DETECTION', 'RECOVERY'] },
      requestId: { type: 'string', format: 'uuid' },
      observedAt: { type: 'string', format: 'date-time' },
      observation: { $ref: '#/components/schemas/TagObservation' },
      readbackUrl: {
        anyOf: [
          {
            type: 'string',
            format: 'uri',
            pattern: '^https://[^\\s]+$',
            maxLength: 2048,
          },
          { type: 'null' },
        ],
      },
      liveRead: { type: 'boolean' },
      recordsTotal: {
        anyOf: [{ type: 'integer', minimum: 0 }, { type: 'null' }],
      },
      uriRecordCount: {
        anyOf: [{ type: 'integer', minimum: 0 }, { type: 'null' }],
      },
    },
    required: [
      'requestId',
      'observedAt',
      'observation',
      'readbackUrl',
      'liveRead',
      'recordsTotal',
      'uriRecordCount',
    ],
    additionalProperties: false,
  },
  Detection: {
    type: 'object',
    properties: {
      id: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      terminalId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      observedAt: { type: 'string', format: 'date-time' },
      observation: { $ref: '#/components/schemas/TagObservation' },
      readbackUrl: {
        anyOf: [
          {
            type: 'string',
            format: 'uri',
            pattern: '^https://[^\\s]+$',
            maxLength: 2048,
          },
          { type: 'null' },
        ],
      },
      liveRead: { type: 'boolean' },
    },
    required: [
      'id',
      'terminalId',
      'observedAt',
      'observation',
      'readbackUrl',
      'liveRead',
    ],
    additionalProperties: false,
  },
  Claim: {
    type: 'object',
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      foreground: { const: true },
      nfcEnabled: { const: true },
      phase: { const: 'IDLE' },
    },
    required: ['requestId', 'foreground', 'nfcEnabled', 'phase'],
    additionalProperties: false,
  },
  Assignment: {
    type: 'object',
    properties: {
      task: { $ref: '#/components/schemas/Task' },
      attemptId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      fencingToken: { type: 'integer', minimum: 1 },
      leaseExpiresAt: { type: 'string', format: 'date-time' },
    },
    required: ['task', 'attemptId', 'fencingToken', 'leaseExpiresAt'],
    additionalProperties: false,
  },
  ClaimResult: {
    type: 'object',
    properties: {
      assignment: {
        anyOf: [{ $ref: '#/components/schemas/Assignment' }, { type: 'null' }],
      },
      serverTime: { type: 'string', format: 'date-time' },
      retryAfterMs: { type: 'integer', minimum: 0 },
    },
    required: ['assignment', 'serverTime', 'retryAfterMs'],
    additionalProperties: false,
  },
  AuthorizeWrite: {
    type: 'object',
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      taskVersion: { type: 'integer', minimum: 0 },
      fencingToken: { type: 'integer', minimum: 1 },
      observation: { $ref: '#/components/schemas/TagObservation' },
      messageSizeBytes: { type: 'integer', minimum: 1 },
      precheckEventId: { type: 'string', format: 'uuid' },
    },
    required: [
      'requestId',
      'taskVersion',
      'fencingToken',
      'observation',
      'messageSizeBytes',
      'precheckEventId',
    ],
    additionalProperties: false,
  },
  WritePermit: {
    type: 'object',
    properties: {
      permitId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      startBefore: { type: 'string', format: 'date-time' },
      serverTime: { type: 'string', format: 'date-time' },
      targetDigest: { type: 'string', pattern: '^[a-f0-9]{64}$' },
      taskVersion: { type: 'integer', minimum: 0 },
      fencingToken: { type: 'integer', minimum: 1 },
    },
    required: [
      'permitId',
      'startBefore',
      'serverTime',
      'targetDigest',
      'taskVersion',
      'fencingToken',
    ],
    additionalProperties: false,
  },
  Verification: {
    type: 'object',
    properties: {
      permitId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      readbackUrl: {
        type: 'string',
        format: 'uri',
        pattern: '^https://[^\\s]+$',
        maxLength: 2048,
      },
      recordsTotal: { const: 1 },
      uriRecordCount: { const: 1 },
      liveRead: { const: true },
      observedAt: { type: 'string', format: 'date-time' },
    },
    required: [
      'permitId',
      'readbackUrl',
      'recordsTotal',
      'uriRecordCount',
      'liveRead',
      'observedAt',
    ],
    additionalProperties: false,
  },
  TaskEvent: {
    oneOf: [
      {
        type: 'object',
        properties: {
          protocolVersion: { const: '1.0' },
          eventId: { type: 'string', format: 'uuid' },
          terminalId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          taskId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          attemptId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          sequence: { type: 'integer', minimum: 1 },
          occurredAt: { type: 'string', format: 'date-time' },
          fencingToken: { type: 'integer', minimum: 1 },
          eventType: { const: 'received' },
          payload: {
            type: 'object',
            properties: {},
            required: [],
            additionalProperties: false,
          },
        },
        required: [
          'protocolVersion',
          'eventId',
          'terminalId',
          'taskId',
          'attemptId',
          'sequence',
          'occurredAt',
          'fencingToken',
          'eventType',
          'payload',
        ],
        additionalProperties: false,
      },
      {
        type: 'object',
        properties: {
          protocolVersion: { const: '1.0' },
          eventId: { type: 'string', format: 'uuid' },
          terminalId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          taskId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          attemptId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          sequence: { type: 'integer', minimum: 1 },
          occurredAt: { type: 'string', format: 'date-time' },
          fencingToken: { type: 'integer', minimum: 1 },
          eventType: { const: 'waiting_tag' },
          payload: {
            type: 'object',
            properties: {},
            required: [],
            additionalProperties: false,
          },
        },
        required: [
          'protocolVersion',
          'eventId',
          'terminalId',
          'taskId',
          'attemptId',
          'sequence',
          'occurredAt',
          'fencingToken',
          'eventType',
          'payload',
        ],
        additionalProperties: false,
      },
      {
        type: 'object',
        properties: {
          protocolVersion: { const: '1.0' },
          eventId: { type: 'string', format: 'uuid' },
          terminalId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          taskId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          attemptId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          sequence: { type: 'integer', minimum: 1 },
          occurredAt: { type: 'string', format: 'date-time' },
          fencingToken: { type: 'integer', minimum: 1 },
          eventType: { const: 'tag_detected' },
          payload: {
            type: 'object',
            properties: {
              observation: { $ref: '#/components/schemas/TagObservation' },
            },
            required: ['observation'],
            additionalProperties: false,
          },
        },
        required: [
          'protocolVersion',
          'eventId',
          'terminalId',
          'taskId',
          'attemptId',
          'sequence',
          'occurredAt',
          'fencingToken',
          'eventType',
          'payload',
        ],
        additionalProperties: false,
      },
      {
        type: 'object',
        properties: {
          protocolVersion: { const: '1.0' },
          eventId: { type: 'string', format: 'uuid' },
          terminalId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          taskId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          attemptId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          sequence: { type: 'integer', minimum: 1 },
          occurredAt: { type: 'string', format: 'date-time' },
          fencingToken: { type: 'integer', minimum: 1 },
          eventType: { const: 'precheck_passed' },
          payload: {
            type: 'object',
            properties: {
              observation: { $ref: '#/components/schemas/TagObservation' },
              messageSizeBytes: { type: 'integer', minimum: 1 },
            },
            required: ['observation', 'messageSizeBytes'],
            additionalProperties: false,
          },
        },
        required: [
          'protocolVersion',
          'eventId',
          'terminalId',
          'taskId',
          'attemptId',
          'sequence',
          'occurredAt',
          'fencingToken',
          'eventType',
          'payload',
        ],
        additionalProperties: false,
      },
      {
        type: 'object',
        properties: {
          protocolVersion: { const: '1.0' },
          eventId: { type: 'string', format: 'uuid' },
          terminalId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          taskId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          attemptId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          sequence: { type: 'integer', minimum: 1 },
          occurredAt: { type: 'string', format: 'date-time' },
          fencingToken: { type: 'integer', minimum: 1 },
          eventType: { const: 'writing' },
          payload: {
            type: 'object',
            properties: {
              permitId: {
                type: 'string',
                minLength: 1,
                maxLength: 64,
                pattern: '^[A-Za-z0-9_-]+$',
              },
            },
            required: ['permitId'],
            additionalProperties: false,
          },
        },
        required: [
          'protocolVersion',
          'eventId',
          'terminalId',
          'taskId',
          'attemptId',
          'sequence',
          'occurredAt',
          'fencingToken',
          'eventType',
          'payload',
        ],
        additionalProperties: false,
      },
      {
        type: 'object',
        properties: {
          protocolVersion: { const: '1.0' },
          eventId: { type: 'string', format: 'uuid' },
          terminalId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          taskId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          attemptId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          sequence: { type: 'integer', minimum: 1 },
          occurredAt: { type: 'string', format: 'date-time' },
          fencingToken: { type: 'integer', minimum: 1 },
          eventType: { const: 'verifying' },
          payload: {
            type: 'object',
            properties: {
              permitId: {
                type: 'string',
                minLength: 1,
                maxLength: 64,
                pattern: '^[A-Za-z0-9_-]+$',
              },
            },
            required: ['permitId'],
            additionalProperties: false,
          },
        },
        required: [
          'protocolVersion',
          'eventId',
          'terminalId',
          'taskId',
          'attemptId',
          'sequence',
          'occurredAt',
          'fencingToken',
          'eventType',
          'payload',
        ],
        additionalProperties: false,
      },
      {
        type: 'object',
        properties: {
          protocolVersion: { const: '1.0' },
          eventId: { type: 'string', format: 'uuid' },
          terminalId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          taskId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          attemptId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          sequence: { type: 'integer', minimum: 1 },
          occurredAt: { type: 'string', format: 'date-time' },
          fencingToken: { type: 'integer', minimum: 1 },
          eventType: { const: 'verified' },
          payload: { $ref: '#/components/schemas/Verification' },
        },
        required: [
          'protocolVersion',
          'eventId',
          'terminalId',
          'taskId',
          'attemptId',
          'sequence',
          'occurredAt',
          'fencingToken',
          'eventType',
          'payload',
        ],
        additionalProperties: false,
      },
      {
        type: 'object',
        properties: {
          protocolVersion: { const: '1.0' },
          eventId: { type: 'string', format: 'uuid' },
          terminalId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          taskId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          attemptId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          sequence: { type: 'integer', minimum: 1 },
          occurredAt: { type: 'string', format: 'date-time' },
          fencingToken: { type: 'integer', minimum: 1 },
          eventType: { const: 'failed' },
          payload: {
            type: 'object',
            properties: {
              code: { type: 'string', maxLength: 64 },
              message: { type: 'string', maxLength: 500 },
              writeMayHaveOccurred: { type: 'boolean' },
              readbackUrl: {
                anyOf: [
                  {
                    type: 'string',
                    format: 'uri',
                    pattern: '^https://[^\\s]+$',
                    maxLength: 2048,
                  },
                  { type: 'null' },
                ],
              },
            },
            required: ['code', 'message', 'writeMayHaveOccurred'],
            additionalProperties: false,
          },
        },
        required: [
          'protocolVersion',
          'eventId',
          'terminalId',
          'taskId',
          'attemptId',
          'sequence',
          'occurredAt',
          'fencingToken',
          'eventType',
          'payload',
        ],
        additionalProperties: false,
      },
      {
        type: 'object',
        properties: {
          protocolVersion: { const: '1.0' },
          eventId: { type: 'string', format: 'uuid' },
          terminalId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          taskId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          attemptId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          sequence: { type: 'integer', minimum: 1 },
          occurredAt: { type: 'string', format: 'date-time' },
          fencingToken: { type: 'integer', minimum: 1 },
          eventType: { const: 'uncertain' },
          payload: {
            type: 'object',
            properties: {
              code: { type: 'string', maxLength: 64 },
              message: { type: 'string', maxLength: 500 },
            },
            required: ['code', 'message'],
            additionalProperties: false,
          },
        },
        required: [
          'protocolVersion',
          'eventId',
          'terminalId',
          'taskId',
          'attemptId',
          'sequence',
          'occurredAt',
          'fencingToken',
          'eventType',
          'payload',
        ],
        additionalProperties: false,
      },
      {
        type: 'object',
        properties: {
          protocolVersion: { const: '1.0' },
          eventId: { type: 'string', format: 'uuid' },
          terminalId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          taskId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          attemptId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          sequence: { type: 'integer', minimum: 1 },
          occurredAt: { type: 'string', format: 'date-time' },
          fencingToken: { type: 'integer', minimum: 1 },
          eventType: { const: 'tag_removed' },
          payload: {
            type: 'object',
            properties: { removalConfirmed: { const: true } },
            required: ['removalConfirmed'],
            additionalProperties: false,
          },
        },
        required: [
          'protocolVersion',
          'eventId',
          'terminalId',
          'taskId',
          'attemptId',
          'sequence',
          'occurredAt',
          'fencingToken',
          'eventType',
          'payload',
        ],
        additionalProperties: false,
      },
      {
        type: 'object',
        properties: {
          protocolVersion: { const: '1.0' },
          eventId: { type: 'string', format: 'uuid' },
          terminalId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          taskId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          attemptId: {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          sequence: { type: 'integer', minimum: 1 },
          occurredAt: { type: 'string', format: 'date-time' },
          fencingToken: { type: 'integer', minimum: 1 },
          eventType: { const: 'write_aborted_before_start' },
          payload: {
            type: 'object',
            properties: {
              permitId: {
                type: 'string',
                minLength: 1,
                maxLength: 64,
                pattern: '^[A-Za-z0-9_-]+$',
              },
              intentPersisted: { const: false },
            },
            required: ['permitId', 'intentPersisted'],
            additionalProperties: false,
          },
        },
        required: [
          'protocolVersion',
          'eventId',
          'terminalId',
          'taskId',
          'attemptId',
          'sequence',
          'occurredAt',
          'fencingToken',
          'eventType',
          'payload',
        ],
        additionalProperties: false,
      },
    ],
  },
  EventBatch: {
    type: 'object',
    properties: {
      events: {
        type: 'array',
        items: { $ref: '#/components/schemas/TaskEvent' },
        minItems: 1,
        maxItems: 100,
      },
    },
    required: ['events'],
    additionalProperties: false,
  },
  EventAck: {
    type: 'object',
    properties: {
      acceptedEventIds: {
        type: 'array',
        items: { type: 'string', format: 'uuid' },
      },
      lastAcceptedSequence: { type: 'integer', minimum: 0 },
      task: { $ref: '#/components/schemas/Task' },
      releaseRequired: { type: 'boolean' },
      serverTime: { type: 'string', format: 'date-time' },
    },
    required: [
      'acceptedEventIds',
      'lastAcceptedSequence',
      'task',
      'releaseRequired',
      'serverTime',
    ],
    additionalProperties: false,
  },
  Heartbeat: {
    type: 'object',
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      phase: { $ref: '#/components/schemas/TerminalPhase' },
      nfcEnabled: { type: 'boolean' },
      foreground: { type: 'boolean' },
      sessionEnabled: { type: 'boolean' },
      activeAttemptId: {
        anyOf: [
          {
            type: 'string',
            minLength: 1,
            maxLength: 64,
            pattern: '^[A-Za-z0-9_-]+$',
          },
          { type: 'null' },
        ],
      },
      lastAcceptedSequence: { type: 'integer', minimum: 0 },
    },
    required: [
      'requestId',
      'phase',
      'nfcEnabled',
      'foreground',
      'sessionEnabled',
      'activeAttemptId',
      'lastAcceptedSequence',
    ],
    additionalProperties: false,
  },
  Sync: {
    type: 'object',
    properties: {
      terminal: { $ref: '#/components/schemas/Terminal' },
      assignment: {
        anyOf: [{ $ref: '#/components/schemas/Assignment' }, { type: 'null' }],
      },
      lastAcceptedSequence: { type: 'integer', minimum: 0 },
      releaseRequired: { type: 'boolean' },
      serverTime: { type: 'string', format: 'date-time' },
    },
    required: [
      'terminal',
      'assignment',
      'lastAcceptedSequence',
      'releaseRequired',
      'serverTime',
    ],
    additionalProperties: false,
  },
  Resolution: {
    type: 'object',
    properties: {
      requestId: { type: 'string', format: 'uuid' },
      expectedVersion: { type: 'integer', minimum: 0 },
      action: {
        type: 'string',
        enum: ['reconcile_matched', 'reconcile_mismatched', 'quarantine'],
      },
      detectionId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      reason: { type: 'string', minLength: 1, maxLength: 500 },
      terminalStopped: { const: true },
      tagRemoved: { const: true },
    },
    required: [
      'requestId',
      'expectedVersion',
      'action',
      'reason',
      'terminalStopped',
      'tagRemoved',
    ],
    additionalProperties: false,
    allOf: [
      {
        if: {
          properties: {
            action: { enum: ['reconcile_matched', 'reconcile_mismatched'] },
          },
        },
        then: { required: ['detectionId'] },
      },
    ],
  },
  AppRelease: {
    type: 'object',
    properties: {
      applicationId: { type: 'string' },
      versionName: { type: 'string' },
      versionCode: { type: 'integer', minimum: 1 },
      downloadUrl: {
        type: 'string',
        format: 'uri',
        pattern: '^https://[^\\s]+$',
        maxLength: 2048,
      },
      sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
      certificateSha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
      minimumProtocol: { type: 'string' },
      releaseNotes: { type: 'string' },
    },
    required: [
      'applicationId',
      'versionName',
      'versionCode',
      'downloadUrl',
      'sha256',
      'certificateSha256',
      'minimumProtocol',
      'releaseNotes',
    ],
    additionalProperties: false,
  },
  VersionResult: {
    type: 'object',
    properties: {
      release: {
        anyOf: [{ $ref: '#/components/schemas/AppRelease' }, { type: 'null' }],
      },
    },
    required: ['release'],
    additionalProperties: false,
  },
  WsNotice: {
    type: 'object',
    properties: {
      protocolVersion: { const: '1.0' },
      eventId: { type: 'string', format: 'uuid' },
      eventType: {
        type: 'string',
        enum: [
          'task.available',
          'task.changed',
          'terminal.revoked',
          'sync.required',
        ],
      },
      terminalId: {
        type: 'string',
        minLength: 1,
        maxLength: 64,
        pattern: '^[A-Za-z0-9_-]+$',
      },
      serverTime: { type: 'string', format: 'date-time' },
    },
    required: [
      'protocolVersion',
      'eventId',
      'eventType',
      'terminalId',
      'serverTime',
    ],
    additionalProperties: false,
  },
  TerminalPage: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: { $ref: '#/components/schemas/Terminal' },
      },
      page: { type: 'integer', minimum: 1 },
      pageSize: { type: 'integer', minimum: 1, maximum: 100 },
      total: { type: 'integer', minimum: 0 },
    },
    required: ['items', 'page', 'pageSize', 'total'],
    additionalProperties: false,
  },
  TaskPage: {
    type: 'object',
    properties: {
      items: { type: 'array', items: { $ref: '#/components/schemas/Task' } },
      page: { type: 'integer', minimum: 1 },
      pageSize: { type: 'integer', minimum: 1, maximum: 100 },
      total: { type: 'integer', minimum: 0 },
    },
    required: ['items', 'page', 'pageSize', 'total'],
    additionalProperties: false,
  },
  BatchPage: {
    type: 'object',
    properties: {
      items: { type: 'array', items: { $ref: '#/components/schemas/Batch' } },
      page: { type: 'integer', minimum: 1 },
      pageSize: { type: 'integer', minimum: 1, maximum: 100 },
      total: { type: 'integer', minimum: 0 },
    },
    required: ['items', 'page', 'pageSize', 'total'],
    additionalProperties: false,
  },
  TaskEvidence: {
    type: 'object',
    additionalProperties: false,
    required: ['task', 'attempts'],
    properties: {
      task: { $ref: '#/components/schemas/Task' },
      attempts: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['attemptId', 'fencingToken', 'events'],
          properties: {
            attemptId: { type: 'string', maxLength: 64 },
            fencingToken: { type: 'integer', minimum: 1 },
            events: {
              type: 'array',
              items: { $ref: '#/components/schemas/TaskEvent' },
            },
          },
        },
      },
    },
  },
};
export type TaskStatus =
  | 'QUEUED'
  | 'ASSIGNED'
  | 'RECEIVED'
  | 'WAITING_TAG'
  | 'PRECHECK'
  | 'WRITING'
  | 'VERIFYING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED'
  | 'EXPIRED'
  | 'UNKNOWN_RESULT';
export type TerminalPhase =
  | 'STOPPED'
  | 'IDLE'
  | 'READ_ONLY'
  | 'WAITING_TAG'
  | 'PRECHECK'
  | 'WRITING'
  | 'VERIFYING'
  | 'WAITING_REMOVAL'
  | 'PAUSED'
  | 'RECONCILING';
export type WritePolicy = 'EMPTY_ONLY' | 'OVERWRITE';
export type Error = {
  code: string;
  message: string;
  data: null;
  trace_id: string;
};
export type Ack = { requestId: string; serverTime: string; version: number };
export type DeviceInfo = {
  manufacturer: string;
  model: string;
  osVersion: string;
  sdkInt: number;
  appVersion: string;
  nfcSupported: boolean;
};
export type PairStart = { requestId: string; deviceInfo: DeviceInfo };
export type PairSession = {
  sessionId: string;
  pairCode: string;
  sessionSecret: string;
  expiresAt: string;
  serverTime: string;
};
export type PairConfirm = {
  requestId: string;
  pairCode: string;
  merchantId: string;
  storeIds: string[];
  terminalName: string;
};
export type PairComplete = {
  requestId: string;
  sessionId: string;
  sessionSecret: string;
  terminalToken: string;
};
export type Terminal = {
  id: string;
  merchantId: string;
  storeIds: string[];
  name: string;
  phase: TerminalPhase;
  online: boolean;
  nfcEnabled: boolean;
  foreground: boolean;
  sessionEnabled: boolean;
  revoked: boolean;
  version: number;
  lastHeartbeatAt: string | null;
  deviceInfo: DeviceInfo;
};
export type Binding = {
  terminal: Terminal;
  credentialExpiresAt: string;
  serverTime: string;
};
export type Rotate = { requestId: string; newTerminalToken: string };
export type ReasonAction = {
  requestId: string;
  expectedVersion: number;
  reason: string;
};
export type EmptyAction = { requestId: string; expectedVersion: number };
export type TaskInput = {
  requestId: string;
  merchantId: string;
  storeId: string;
  terminalId: string;
  entryId?: string;
  targetUrl?: string;
  writePolicy: WritePolicy;
  overwriteReason?: string;
  expiresAt: string;
};
export type Task = {
  id: string;
  merchantId: string;
  storeId: string;
  terminalId: string;
  entryId: string | null;
  batchId: string | null;
  sequence: number;
  targetUrl: string;
  targetDigest: string;
  writePolicy: WritePolicy;
  status: TaskStatus;
  version: number;
  cancelRequested: boolean;
  writeAuthorized: boolean;
  slotHeld: boolean;
  currentAttemptId: string | null;
  expiresAt: string;
  createdAt: string;
};
export type Batch = {
  id: string;
  merchantId: string;
  storeId: string;
  terminalId: string;
  status: 'QUEUED' | 'RUNNING' | 'PAUSED' | 'COMPLETED' | 'CANCELLED';
  total: number;
  succeeded: number;
  failed: number;
  unknown: number;
  cancelled: number;
  pending: number;
  version: number;
};
export type ImportMetadata = {
  requestId: string;
  merchantId: string;
  storeId: string;
  terminalId: string;
  writePolicy: WritePolicy;
  overwriteReason?: string;
  expiresAt: string;
};
export type ImportPreview = {
  validationId: string;
  previewHash: string;
  expiresAt: string;
  totalRows: number;
  validRows: number;
  rows?: { sequence: number; targetUrl: string }[];
  errors: { row: number; code: string; message: string }[];
  warnings: { row: number; code: string; message: string }[];
};
export type BatchConfirm = {
  requestId: string;
  validationId: string;
  previewHash: string;
};
export type TagObservation = {
  sampleLabel: string;
  techList: string[];
  uid: string | null;
  ndefType: string | null;
  maxSizeBytes: number | null;
  writable: boolean | null;
  readOutcome: 'OK' | 'FAILED' | 'NOT_NDEF';
  existingContent: 'EMPTY' | 'NONEMPTY' | 'UNKNOWN';
  recordCount: number | null;
};
export type DetectionReport = {
  purpose?: 'DETECTION' | 'RECOVERY';
  requestId: string;
  observedAt: string;
  observation: TagObservation;
  readbackUrl: string | null;
  liveRead: boolean;
  recordsTotal: number | null;
  uriRecordCount: number | null;
};
export type Detection = {
  id: string;
  terminalId: string;
  observedAt: string;
  observation: TagObservation;
  readbackUrl: string | null;
  liveRead: boolean;
};
export type Claim = {
  requestId: string;
  foreground: true;
  nfcEnabled: true;
  phase: 'IDLE';
};
export type Assignment = {
  task: Task;
  attemptId: string;
  fencingToken: number;
  leaseExpiresAt: string;
};
export type ClaimResult = {
  assignment: Assignment | null;
  serverTime: string;
  retryAfterMs: number;
};
export type AuthorizeWrite = {
  requestId: string;
  taskVersion: number;
  fencingToken: number;
  observation: TagObservation;
  messageSizeBytes: number;
  precheckEventId: string;
};
export type WritePermit = {
  permitId: string;
  startBefore: string;
  serverTime: string;
  targetDigest: string;
  taskVersion: number;
  fencingToken: number;
};
export type Verification = {
  permitId: string;
  readbackUrl: string;
  recordsTotal: 1;
  uriRecordCount: 1;
  liveRead: true;
  observedAt: string;
};
export type TaskEvent =
  | {
      protocolVersion: '1.0';
      eventId: string;
      terminalId: string;
      taskId: string;
      attemptId: string;
      sequence: number;
      occurredAt: string;
      fencingToken: number;
      eventType: 'received';
      payload: {};
    }
  | {
      protocolVersion: '1.0';
      eventId: string;
      terminalId: string;
      taskId: string;
      attemptId: string;
      sequence: number;
      occurredAt: string;
      fencingToken: number;
      eventType: 'waiting_tag';
      payload: {};
    }
  | {
      protocolVersion: '1.0';
      eventId: string;
      terminalId: string;
      taskId: string;
      attemptId: string;
      sequence: number;
      occurredAt: string;
      fencingToken: number;
      eventType: 'tag_detected';
      payload: { observation: TagObservation };
    }
  | {
      protocolVersion: '1.0';
      eventId: string;
      terminalId: string;
      taskId: string;
      attemptId: string;
      sequence: number;
      occurredAt: string;
      fencingToken: number;
      eventType: 'precheck_passed';
      payload: { observation: TagObservation; messageSizeBytes: number };
    }
  | {
      protocolVersion: '1.0';
      eventId: string;
      terminalId: string;
      taskId: string;
      attemptId: string;
      sequence: number;
      occurredAt: string;
      fencingToken: number;
      eventType: 'writing';
      payload: { permitId: string };
    }
  | {
      protocolVersion: '1.0';
      eventId: string;
      terminalId: string;
      taskId: string;
      attemptId: string;
      sequence: number;
      occurredAt: string;
      fencingToken: number;
      eventType: 'verifying';
      payload: { permitId: string };
    }
  | {
      protocolVersion: '1.0';
      eventId: string;
      terminalId: string;
      taskId: string;
      attemptId: string;
      sequence: number;
      occurredAt: string;
      fencingToken: number;
      eventType: 'verified';
      payload: Verification;
    }
  | {
      protocolVersion: '1.0';
      eventId: string;
      terminalId: string;
      taskId: string;
      attemptId: string;
      sequence: number;
      occurredAt: string;
      fencingToken: number;
      eventType: 'failed';
      payload: {
        code: string;
        message: string;
        writeMayHaveOccurred: boolean;
        readbackUrl?: string | null;
      };
    }
  | {
      protocolVersion: '1.0';
      eventId: string;
      terminalId: string;
      taskId: string;
      attemptId: string;
      sequence: number;
      occurredAt: string;
      fencingToken: number;
      eventType: 'uncertain';
      payload: { code: string; message: string };
    }
  | {
      protocolVersion: '1.0';
      eventId: string;
      terminalId: string;
      taskId: string;
      attemptId: string;
      sequence: number;
      occurredAt: string;
      fencingToken: number;
      eventType: 'tag_removed';
      payload: { removalConfirmed: true };
    }
  | {
      protocolVersion: '1.0';
      eventId: string;
      terminalId: string;
      taskId: string;
      attemptId: string;
      sequence: number;
      occurredAt: string;
      fencingToken: number;
      eventType: 'write_aborted_before_start';
      payload: { permitId: string; intentPersisted: false };
    };
export type EventBatch = { events: TaskEvent[] };
export type EventAck = {
  acceptedEventIds: string[];
  lastAcceptedSequence: number;
  task: Task;
  releaseRequired: boolean;
  serverTime: string;
};
export type Heartbeat = {
  requestId: string;
  phase: TerminalPhase;
  nfcEnabled: boolean;
  foreground: boolean;
  sessionEnabled: boolean;
  activeAttemptId: string | null;
  lastAcceptedSequence: number;
};
export type Sync = {
  terminal: Terminal;
  assignment: Assignment | null;
  lastAcceptedSequence: number;
  releaseRequired: boolean;
  serverTime: string;
};
export type Resolution = {
  requestId: string;
  expectedVersion: number;
  action: 'reconcile_matched' | 'reconcile_mismatched' | 'quarantine';
  detectionId?: string;
  reason: string;
  terminalStopped: true;
  tagRemoved: true;
};
export type AppRelease = {
  applicationId: string;
  versionName: string;
  versionCode: number;
  downloadUrl: string;
  sha256: string;
  certificateSha256: string;
  minimumProtocol: string;
  releaseNotes: string;
};
export type VersionResult = { release: AppRelease | null };
export type WsNotice = {
  protocolVersion: '1.0';
  eventId: string;
  eventType:
    'task.available' | 'task.changed' | 'terminal.revoked' | 'sync.required';
  terminalId: string;
  serverTime: string;
};
export type TerminalPage = {
  items: Terminal[];
  page: number;
  pageSize: number;
  total: number;
};
export type TaskPage = {
  items: Task[];
  page: number;
  pageSize: number;
  total: number;
};
export type BatchPage = {
  items: Batch[];
  page: number;
  pageSize: number;
  total: number;
};
export type TaskEvidence = {
  task: Task;
  attempts: { attemptId: string; fencingToken: number; events: TaskEvent[] }[];
};
