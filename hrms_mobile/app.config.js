const fs = require("fs");
const path = require("path");

module.exports = ({ config }) => {
  const localFile = path.resolve(__dirname, "google-services.json");
  const googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON ||
    (fs.existsSync(localFile) ? "./google-services.json" : undefined);

  const android = { ...(config.android || {}) };
  if (googleServicesFile) {
    android.googleServicesFile = googleServicesFile;
  } else {
    delete android.googleServicesFile;
  }

  return {
    ...config,
    android,
  };
};
