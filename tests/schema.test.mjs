import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
test('bundled catalog conforms to the cross-language JSON Schema', () => {
  const schema = JSON.parse(readFileSync('catalog/catalog.schema.json'));
  const data = JSON.parse(readFileSync('catalog/catalog.json'));
  const ajv = new Ajv({ strict: false });
  const validate = ajv.compile(schema);
  assert.equal(validate(data), true, JSON.stringify(validate.errors));
});

test('catalog schema enums stay in sync with spec/enums.json', () => {
  const schema = JSON.parse(readFileSync('catalog/catalog.schema.json', 'utf8'));
  const enums = JSON.parse(readFileSync('spec/enums.json', 'utf8'));
  const unique = (obj) => [...new Set(Object.values(obj))].sort();
  const modelProps = schema.properties.models.items.properties;
  const offeringProps = schema.properties.offerings.items.properties;
  assert.deepEqual([...modelProps.tier.enum].sort(), unique(enums.Tier));
  assert.deepEqual([...offeringProps.tier.enum].sort(), unique(enums.Tier));
  assert.deepEqual([...modelProps.speciality.enum].sort(), unique(enums.Speciality));
  assert.deepEqual([...offeringProps.speciality.enum].sort(), unique(enums.Speciality));
});
