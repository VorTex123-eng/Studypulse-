import test from 'node:test';
import assert from 'node:assert/strict';
import { circleMaterialStatus } from '../lib/circleMaterial.js';
const long = 'Atomic radius decreases across a period because effective nuclear charge rises while shielding changes slowly and electrons feel stronger attraction. '.repeat(2);
test('admin choice is preserved with one precise state for each availability', () => {
  assert.equal(circleMaterialStatus({choice:'admin',circleLoaded:true,sharedState:'never',aiConsent:true}).code,'not-shared');
  assert.equal(circleMaterialStatus({choice:'admin',circleLoaded:true,sharedState:'off',aiConsent:true}).code,'sharing-off');
  assert.equal(circleMaterialStatus({choice:'admin',circleLoaded:false,aiConsent:true}).code,'sync-unavailable');
  assert.equal(circleMaterialStatus({choice:'admin',circleLoaded:true,backendDown:true,sharedState:'never',aiConsent:true}).code,'sync-unavailable');
  const ready=circleMaterialStatus({choice:'admin',sharedText:long,sharedName:'Periodicity notes',circleLoaded:true,sharedState:'shared',aiConsent:true});
  assert.equal(ready.ready,true); assert.match(ready.adminLabel,/Periodicity notes/); assert.equal(ready.message,'');
});
test('own and changed material never blame admin choice', () => {
  assert.match(circleMaterialStatus({choice:'mine',aiConsent:true}).message,/Diagnostic/);
  assert.match(circleMaterialStatus({choice:'change',aiConsent:true}).message,/Changed material/);
  assert.equal(circleMaterialStatus({choice:'mine',ownText:long,aiConsent:false}).code,'consent-off');
});
