// Runlist test runtime: JSON Schema validation of response bodies.
//
// src/schemas/*.json are draft 2020-12 (the same files as the sibling Python, Java and Robot
// suites). They use only keywords that draft-07 shares, so the build strips `$schema` and the
// sandbox's Ajv 6 validates them; cross-file `$ref`s ("common.json#/$defs/id") resolve by `$id`.
// The build replaces the placeholder below with every schema, keyed by file name.

(function (RL) {
  'use strict';

  RL.SCHEMAS = /* @@SCHEMAS@@ */ {};
  const BASE_ID = 'https://runlist.test/schemas/';
  let ajv = null;

  function instance() {
    if (ajv) return ajv;
    const Ajv = require('ajv');
    ajv = new Ajv({ allErrors: true, jsonPointers: false });
    Object.keys(RL.SCHEMAS).forEach(function (name) {
      ajv.addSchema(RL.SCHEMAS[name]);
    });
    return ajv;
  }

  RL.schemaNames = function () {
    return Object.keys(RL.SCHEMAS).sort();
  };

  /** Every violation of schema `name` by `body`, as "$.path: message" lines (empty: valid). */
  RL.schemaErrors = function (name, body) {
    const key = String(name).replace(/\.json$/, '');
    if (!RL.SCHEMAS[key]) throw new Error('Unknown schema ' + key + '. Known: ' + RL.schemaNames().join(', '));
    const validate = instance().getSchema(BASE_ID + key + '.json');
    if (validate(body)) return [];
    return (validate.errors || []).map(function (e) {
      let detail = e.message;
      if (e.params && e.params.additionalProperty) detail += ' (' + e.params.additionalProperty + ')';
      if (e.params && e.params.allowedValues) detail += ' ' + RL.show(e.params.allowedValues);
      return '$' + (e.dataPath || '') + ': ' + detail;
    });
  };
})(RL);
