module.exports = ({ config }) => ({
  ...config,
  extra: {
    ...(config.extra ?? {}),
    orchestratorUrl: process.env.EXPO_PUBLIC_ORCHESTRATOR_URL ?? ""
  }
});
