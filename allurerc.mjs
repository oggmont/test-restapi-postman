// Allure 3 report configuration: `make report` / `make serve` (npx allure …), and the CI pipeline.
// Docs: https://allurereport.org/docs/v3/configure/

/** True when the result carries the Allure label `tag` = `tag` (the case tags; src/reporting/allure.js). */
const hasTag = (data, tag) => {
  const labels = data.labels ?? [];
  if (Array.isArray(labels)) {
    return labels.some((l) => l.name === "tag" && l.value === tag);
  }
  const value = labels.tag;
  return Array.isArray(value) ? value.includes(tag) : value === tag;
};

export default {
  name: "Runlist API tests (dev) · Postman · Newman",
  output: "./reports/allure-report",
  historyPath: "./reports/history.jsonl",
  hideLabels: ["thread", "host", "framework", "language", /^_/],
  categories: [
    {
      // tags known-issue + F-nn: reported as skipped; each one is described in docs/FINDINGS.md
      name: "Known API differences (docs/FINDINGS.md)",
      matchers: [(data) => hasTag(data, "known-issue")],
      groupByMessage: false,
      expand: true,
    },
    {
      name: "Product errors",
      matchers: { statuses: ["failed"] },
      expand: true,
    },
    {
      name: "Test errors",
      matchers: { statuses: ["broken"] },
    },
  ],
  plugins: {
    awesome: {
      options: {
        reportLanguage: "en",
        singleFile: true,
        groupBy: ["parentSuite", "suite"],
      },
    },
  },
};
