// Runlist test runtime: the entry points the generated request scripts call.
//
//   pre-request:  RL.arrange(meta, async (g) => { …Given… })   arrange, then the request is sent
//   test:         RL.verify(meta, async (t) => { …Then… })      assert, clean up, report
//   Setup / Teardown folders: RL.setup(), RL.setupDone(), RL.teardown()
//
// `meta` is written by the build: { id, title, method, path, as, known, skip, admin, data }.

(function (RL) {
  'use strict';

  function fail(name, error) {
    pm.test(name, function () {
      throw error;
    });
  }

  /** Pre-request script of a case. */
  RL.arrange = function (meta, given) {
    RL.Case.resetLocals();
    if (!RL.guard()) return;
    if (meta.skip) {
      pm.test.skip(meta.id + ' skipped on purpose: ' + meta.skip, function () {});
      pm.execution.skipRequest();
      return;
    }
    (async function () {
      let c = null;
      try {
        const data = await RL.RunData.ensure();
        c = new RL.Case(meta, data);
        if (meta.admin) {
          const admin = await data.admin();
          if (admin) c.local('admin', admin.username);
          else c.skip('needs the admin credentials (admin_username / admin_password); see docs/RUNNING.md');
        }
        if (!c.skipped && given) await given(c);
        const broken = c.failures();
        if (broken.length) throw new RL.SetupError('setup: ' + broken.map((f) => f.name + ': ' + f.error.message).join('; '));
        if (c.skipped) {
          pm.test.skip(meta.id + ' skipped: ' + c.skipped, function () {});
          await finish(c);
          pm.execution.skipRequest();
          return;
        }
        if (meta.as && meta.as !== 'anon') c.local('token', await c.token(meta.as));
        Object.keys(c.scope.users).forEach((alias) => c.local(alias, c.scope.users[alias].username));
        Object.keys(c.scope.vars).forEach((k) => c.local(k, c.scope.vars[k]));
        c.save();
        c.data.save();
      } catch (e) {
        fail(meta.id + ' setup failed (broken test, not an API answer): ' + e.message, e);
        if (c) await finish(c);
        pm.execution.skipRequest();
      }
    })();
  };

  async function finish(c) {
    const leftovers = await c.scope.close();
    if (leftovers.length) console.warn(c.meta.id + ' could not delete: ' + leftovers.join(' | '));
    c.data.save();
    return leftovers;
  }

  /** Test script of a case. */
  RL.verify = function (meta, then) {
    (async function () {
      const data = RL.RunData.load();
      if (!data) {
        fail(meta.id + ': no run data (the pre-request script did not run?)', new Error('no run data'));
        return;
      }
      const c = RL.Case.restore(meta, data);
      try {
        const main = RL.Response.fromPm(meta.method, pm.request.url.toString(), pm.response);
        c.useResponse(main, meta.as || 'anon', meta.method, pm.request.url.getPath());
        if (then) await then(c);
      } catch (e) {
        c.checks.push({ name: 'the test script ran to the end', error: e });
      } finally {
        await finish(c);
        c.emit();
      }
    })().catch(function (e) {
      fail(meta.id + ': runtime error', e);
    });
  };

  // ---- the run's own setup and teardown (§4.5) ----------------------------------------------------
  /** Setup folder, pre-request: deletes a previous run's users, then creates this run's data. */
  RL.setup = function () {
    RL.Case.resetLocals();
    if (!RL.guard()) return;
    (async function () {
      try {
        const previous = RL.RunData.load();
        if (previous) await previous.close();
        await RL.RunData.create();
      } catch (e) {
        pm.variables.set('rl.setup_error', e.message);
        fail('Run setup failed: ' + e.message, e);
        pm.execution.setNextRequest('Delete the run data');
        pm.execution.skipRequest();
      }
    })();
  };

  /** Setup folder, test script. */
  RL.setupDone = function () {
    const data = RL.RunData.load();
    pm.test('the API is up and the run data exists (§4.5)', function () {
      if (pm.response.code !== 200) throw new Error('API answered ' + pm.response.code);
      if (!data) throw new Error('no run data');
    });
    if (data) {
      console.log('Run ' + data.run + ': owner ' + data.users.owner.username + ', playlists ' + JSON.stringify(data.playlists));
    }
  };

  /** Teardown folder, test script: DELETE /me for every user the run created (§3 rule 7). */
  RL.teardown = function () {
    (async function () {
      const data = RL.RunData.load();
      if (!data) {
        pm.test('nothing to delete: no run data', function () {});
        return;
      }
      const failed = await data.close();
      pm.test('the run users are deleted (' + data.run + ')', function () {
        if (failed.length) throw new Error('could not delete ' + failed.join(', ') + ' (run `make sweep`)');
      });
    })().catch(function (e) {
      fail('Teardown failed: ' + e.message, e);
    });
  };
})(RL);
