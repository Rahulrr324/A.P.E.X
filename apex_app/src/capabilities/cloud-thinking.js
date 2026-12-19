// T-51 — the CLOUD THINKING owner switches, as ECP actions.
//
// Enabling a model tier is an OWNER ACTION THROUGH THE ECP, one action per tier: `cloud.enable` is
// the Tier 2 (cloud) switch, `local.enable` is the Tier 1 (local) switch, and each is an ordinary
// user-origin write capability, so the control plane authorizes it exactly as any other owner action
// (and denies it under Lockdown like every other write). `model.disable` is the one-click-off: one
// action that stops ALL model tiers. `privacy.enable` / `privacy.disable` set PRIVACY MODE, which
// tags every line private so the router keeps it on the local tier.
//
// Nothing here is model-callable: origins are [user] only and plannable is false, so a model
// proposal can never switch a provider on or off. The HUDs only read the state and send the
// one-click-off action on the owner click.

const NO_INPUT = 'this action takes no input fields';

function expectEmpty(input, name) {
  if (input !== null && input !== undefined && (typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length > 0)) {
    throw new Error(`${name}: ${NO_INPUT}`);
  }
  return {};
}

export function cloudThinkingActions(brain) {
  if (!brain || typeof brain.setTierEnabled !== 'function' || typeof brain.describe !== 'function') {
    throw new TypeError('cloudThinkingActions requires a CloudBrain');
  }
  const base = (name, description, execute, verifyDetail, verify) => ({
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
      return verify(data, data?.requested)
        ? { ok: true, detail: verifyDetail }
        : { ok: false, detail: 'the switch did not reach the requested state' };
    },
  });

  const tierAction = (name, tier, on, description) => base(
    name,
    description,
    () => {
      const state = brain.setTierEnabled(tier, on, 'owner');
      const data = { ...state, requested: on };
      const label = tier === 'local' ? 'local tier' : 'cloud tier';
      const summary = `CLOUD THINKING: ${on ? 'ON' : 'OFF'} (${label})`;
      return {
        summary,
        data,
        display: on
          ? `${summary}. Model-derived intents are labelled inferred, the tier used is shown on every reply, and each proposal passes through the ECP like any other.`
          : `${summary}. ${tier === 'cloud' ? 'No content is sent to the cloud tier.' : 'The local model tier stops answering.'} The deterministic tier keeps working.`,
      };
    },
    on ? `CLOUD THINKING is on for the ${tier} tier` : `CLOUD THINKING is off for the ${tier} tier`,
    (data, requested) => data?.tierEnabled === requested && data?.tier === tier,
  );

  return [
    tierAction(
      'cloud.enable', 'cloud', true,
      "Turn the cloud model tier (Tier 2) on. It is an OpenAI-compatible HTTPS endpoint with the key the owner configured, read from the environment or Windows Credential Manager and never stored. Private content is never routed to this tier.",
    ),
    tierAction(
      'cloud.disable', 'cloud', false,
      'Turn the cloud model tier (Tier 2) off. No content is sent to any cloud endpoint.',
    ),
    tierAction(
      'local.enable', 'local', true,
      'Turn the local model tier (Tier 1) on. It is an OpenAI-compatible endpoint on this machine (for example a local Ollama or llama.cpp server the owner runs). Classification, short rewrites and anything tagged private go here.',
    ),
    tierAction(
      'local.disable', 'local', false,
      'Turn the local model tier (Tier 1) off.',
    ),
    base(
      'model.disable',
      'Turn CLOUD THINKING off for every model tier at once. This is the one-click-off: all model calls stop and the deterministic tier keeps answering.',
      () => {
        const cloud = brain.setTierEnabled('cloud', false, 'owner');
        const local = brain.setTierEnabled('local', false, 'owner');
        const data = { ...cloud, ...local, tier: 'all', tierEnabled: false, requested: false };
        return {
          summary: 'CLOUD THINKING: OFF',
          data,
          display: 'CLOUD THINKING: OFF. No model calls are made on any tier.',
        };
      },
      'CLOUD THINKING is off on every tier',
      (data, requested) => data?.tierEnabled === false && requested === false,
    ),
    base(
      'privacy.enable',
      'Turn PRIVACY MODE on. While it is on, every line is tagged private: it is kept on the local model tier and never routed to the cloud tier, and remembered turns stay out of every cloud-bound packet.',
      () => {
        const data = { ...brain.setPrivacyMode('on', 'owner'), requested: true };
        return {
          summary: 'PRIVACY MODE: ON',
          data,
          display: 'PRIVACY MODE: ON. Your words stay on the local tier; nothing goes to the cloud tier.',
        };
      },
      'PRIVACY MODE is on',
      (data, requested) => data?.privacyMode === 'on' && requested === true,
    ),
    base(
      'privacy.disable',
      'Turn PRIVACY MODE off. Lines are private only when explicitly tagged private, when they match a configured privacy marker, or when they carry secret-shaped content.',
      () => {
        const data = { ...brain.setPrivacyMode('off', 'owner'), requested: false };
        return {
          summary: 'PRIVACY MODE: OFF',
          data,
          display: 'PRIVACY MODE: OFF. Explicitly tagged lines and the configured privacy markers still keep content on the local tier.',
        };
      },
      'PRIVACY MODE is off',
      (data, requested) => data?.privacyMode === 'off' && requested === false,
    ),
  ];
}
