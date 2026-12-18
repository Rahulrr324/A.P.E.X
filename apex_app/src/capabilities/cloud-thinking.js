// T-51 Phase 1 — the CLOUD THINKING owner switch, as ECP actions.
//
// Enabling the provider is an OWNER ACTION THROUGH THE ECP: `cloud.enable` is an ordinary user-origin
// write capability, so the control plane authorizes it exactly as any other owner action (and denies
// it under Lockdown like every other write). Nothing here is model-callable: origins are [user] only,
// so a model proposal can never switch the provider on or off. The HUDs only read the state and send
// the one-click-off action on the owner's click.

const NO_INPUT = 'this action takes no input fields';

function expectEmpty(input, name) {
  if (input !== null && input !== undefined && (typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length > 0)) {
    throw new Error(`${name}: ${NO_INPUT}`);
  }
  return {};
}

export function cloudThinkingActions(brain) {
  if (!brain || typeof brain.setEnabled !== 'function' || typeof brain.describe !== 'function') {
    throw new TypeError('cloudThinkingActions requires a CloudBrain');
  }
  const base = (name, description, execute, verifyDetail) => ({
    name,
    description,
    inputHint: '{}',
    permission: 'write',
    origins: ['user'],
    plannable: false,
    domain: 'system',
    autonomyLevel: 'L2',
    maxAutonomy: 2,
    reversibility: 'reversible',
    blastRadius: 'local_state',
    validate(input) {
      return expectEmpty(input, name);
    },
    async execute() {
      return execute();
    },
    async verify(_ctx, _input, result) {
      const data = result?.data;
      return data?.enabled === result?.data?.requested
        ? { ok: true, detail: verifyDetail }
        : { ok: false, detail: 'the cloud thinking switch did not reach the requested state' };
    },
  });
  return [
    base('cloud.enable', 'Turn CLOUD THINKING on. Model output stays proposal-only through the ECP; the key is read from the environment or Windows Credential Manager and never stored.', () => {
      const data = { ...brain.setEnabled(true, 'owner'), requested: true };
      return { summary: 'CLOUD THINKING: ON', data, display: 'CLOUD THINKING: ON. Model-derived intents are labelled inferred and pass through the ECP like any proposal.' };
    }, 'CLOUD THINKING is on'),
    base('cloud.disable', 'Turn CLOUD THINKING off. All model calls stop; the deterministic tiers keep answering.', () => {
      const data = { ...brain.setEnabled(false, 'owner'), requested: false };
      return { summary: 'CLOUD THINKING: OFF', data, display: 'CLOUD THINKING: OFF. No model calls are made.' };
    }, 'CLOUD THINKING is off'),
  ];
}
