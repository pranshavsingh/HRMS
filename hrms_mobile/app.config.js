const fs = require("fs");
const path = require("path");
const appJson = require("./app.json");

module.exports = ({ config }) => {
  const base = appJson.expo || config || {};
  const localFile = path.resolve(__dirname, "google-services.json");
  const googleServicesFile =
    process.env.GOOGLE_SERVICES_JSON ||
    (fs.existsSync(localFile) ? "./google-services.json" : undefined);

  const android = { ...(base.android || {}) };
  if (googleServicesFile) {
    android.googleServicesFile = googleServicesFile;
  } else {
    delete android.googleServicesFile;
  }

  return {
    ...base,
    android,
  };
};
