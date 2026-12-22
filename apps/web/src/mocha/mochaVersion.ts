/** Raise this in the commit a release is built from: the `v*-mocha` tag is made after the build. */
const MOCHA_VERSION = "1.2.1";

/** The commit tells two builds of one version apart. It is empty when the source is not a checkout. */
export const MOCHA_BUILD = [MOCHA_VERSION, import.meta.env.MOCHA_COMMIT]
  .filter(Boolean)
  .join(" · ");
