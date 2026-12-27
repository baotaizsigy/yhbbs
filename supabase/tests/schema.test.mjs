// Functional test for supabase/schema.sql using PGlite (Postgres in WASM) + mock Supabase auth/storage
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const db = new PGlite();
const results = [];
let failures = 0;

async function run(name, fn) {
  try {
    await fn();
    results.push(`PASS  ${name}`);
  } catch (e) {
    failures += 1;
    results.push(`FAIL  ${name}\n      ${e.message}`);
  }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function assertEq(a, b, msg) {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw new Error(`${msg || 'not equal'}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);
  }
}

// Run as given role + JWT sub inside a transaction (commits unless fn throws)
async function tx(role, sub, fn) {
  await db.exec('BEGIN');
  try {
    await db.query(`select set_config('role', $1, true)`, [role]);
    const claims = JSON.stringify({ sub: sub || '', role });
    await db.query(
      `select set_config('request.jwt.claims', $1, true),
              set_config('request.jwt.claim.role', $2, true),
              set_config('request.jwt.claim.sub', $3, true)`,
      [claims, role, sub || '']
    );
    const out = await fn();
    await db.exec('COMMIT');
    return out;
  } catch (e) {
    await db.exec('ROLLBACK');
    throw e;
  }
}
const q = async (sql, params) => (await db.query(sql, params)).rows;

async function expectError(role, sub, fn, re) {
  let threw = false;
  try {
    await tx(role, sub, fn);
  } catch (e) {
    threw = true;
    if (re && !re.test(e.message)) throw new Error(`unexpected error: ${e.message}`);
  }
  if (!threw) throw new Error('expected an error but operation succeeded');
}

async function main() {
  // ---------- bootstrap mock + schema ----------
  await db.exec(readFileSync(new URL('./mock-supabase.sql', import.meta.url), 'utf8'));
  const schema = readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
  await db.exec(schema);
  results.push('PASS  schema.sql first run');
  await db.exec(schema);
  results.push('PASS  schema.sql second run (idempotent)');

  // ---------- seed users via auth.users trigger ----------
  const users = {};
  for (const [key, meta] of [
    ['admin', { username: 'admin', display_name: '管理员' }],
    ['bob', { username: 'bob', display_name: 'Bob' }],
    ['carol', { username: 'carol', display_name: 'Carol' }],
    ['dave', { username: 'dave', display_name: 'Dave' }],
    ['alice', { username: 'alice', display_name: 'Alice', approved: false, apply_note: '高一(3)班 张三 申请' }],
  ]) {
    const rows = await q(
      `insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id`,
      [`${key}@example.com`, JSON.stringify(meta)]
    );
    users[key] = rows[0].id;
  }

  await run('handle_new_user creates profiles; first user is admin; pending apply approved=false', async () => {
    const byName = Object.fromEntries((await q('select username, role, approved, apply_note from public.profiles')).map((r) => [r.username, r]));
    assertEq(byName.admin.role, 'admin');
    assertEq(byName.bob.role, 'user');
    assertEq(byName.bob.approved, true);
    assertEq(byName.alice.approved, false);
    assertEq(byName.alice.apply_note, '高一(3)班 张三 申请');
  });

  // board ids
  const boards = Object.fromEntries((await q('select id, slug, kind from public.boards')).map((b) => [b.slug, b]));
  assert(boards.confession && boards['campus-life'], 'seed boards missing');

  let bobPostId;
  let bobAnonPostId;
  let bobPollPostId;

  await run('bob can create post; spoofed author_id rejected', async () => {
    const r = await tx('authenticated', users.bob, async () =>
      (await q(
        `insert into public.posts (board_id, author_id, title, content)
         values ($1, $2, 'Hello', 'First post content') returning id`,
        [boards['campus-life'].id, users.bob]
      ))[0]
    );
    bobPostId = r.id;
    assert(bobPostId, 'post not created');

    await expectError('authenticated', users.bob, async () => {
      await q(`insert into public.posts (board_id, author_id, content) values ($1, $2, 'spoof')`, [boards['campus-life'].id, users.admin]);
    }, /row-level security/i);
  });

  await run('anon can read feed, cannot insert', async () => {
    const rows = await tx('anon', null, async () => q(`select id, author_name from public.post_feed where id = $1`, [bobPostId]));
    assertEq(rows.length, 1);
    assertEq(rows[0].author_name, 'Bob');
    await expectError('anon', null, async () => {
      await q(`insert into public.posts (board_id, author_id, content) values ($1, $2, 'x')`, [boards['campus-life'].id, users.bob]);
    }, /row-level security|permission denied/i);
  });

  await run('like insert increments like_count (internal trigger + guard interplay)', async () => {
    await tx('authenticated', users.carol, async () => {
      await q(`insert into public.post_likes (post_id, user_id) values ($1, $2)`, [bobPostId, users.carol]);
    });
    const row = (await q(`select like_count from public.posts where id = $1`, [bobPostId]))[0];
    assertEq(row.like_count, 1);
    await tx('authenticated', users.carol, async () => {
      await q(`delete from public.post_likes where post_id = $1 and user_id = $2`, [bobPostId, users.carol]);
    });
    assertEq((await q(`select like_count from public.posts where id = $1`, [bobPostId]))[0].like_count, 0);
  });

  await run('bob cannot forge like_count via direct update; display_name edit allowed', async () => {
    await tx('authenticated', users.bob, async () => {
      await q(`update public.posts set like_count = 999 where id = $1`, [bobPostId]);
    });
    assertEq((await q(`select like_count from public.posts where id = $1`, [bobPostId]))[0].like_count, 0);
    await tx('authenticated', users.bob, async () => {
      await q(`update public.profiles set display_name = 'Bobby' where id = $1`, [users.bob]);
    });
    assertEq((await q(`select display_name from public.profiles where id = $1`, [users.bob]))[0].display_name, 'Bobby');
  });

  await run('bob cannot self-promote to admin or unban himself', async () => {
    await tx('authenticated', users.bob, async () => {
      await q(`update public.profiles set role = 'admin', approved = false, banned_until = null where id = $1`, [users.bob]);
    });
    const p = (await q(`select role, approved from public.profiles where id = $1`, [users.bob]))[0];
    assertEq(p.role, 'user');
    assertEq(p.approved, true);
  });

  await run('anonymous post is masked for others, visible to owner and staff', async () => {
    bobAnonPostId = await tx('authenticated', users.bob, async () =>
      (await q(
        `insert into public.posts (board_id, author_id, content, is_anonymous) values ($1, $2, 'secret crush', true) returning id`,
        [boards.confession.id, users.bob]
      ))[0].id
    );
    const asCarol = (await tx('authenticated', users.carol, async () => q(`select author_id, author_username, author_name from public.post_feed where id = $1`, [bobAnonPostId])))[0];
    assertEq(asCarol.author_id, null);
    assertEq(asCarol.author_username, null);
    assert(/^匿名同学 #/.test(asCarol.author_name), 'alias missing: ' + asCarol.author_name);

    const asAnon = (await q(`select author_id, author_name from public.post_feed where id = $1`, [bobAnonPostId]))[0];
    // note: run as superuser here → is_staff() false, uid null → masked
    assertEq(asAnon.author_id, null);

    const asOwner = (await tx('authenticated', users.bob, async () => q(`select author_id, author_username from public.post_feed where id = $1`, [bobAnonPostId])))[0];
    assertEq(asOwner.author_id, users.bob);
    assertEq(asOwner.author_username, 'bob');

    const asStaff = (await tx('authenticated', users.admin, async () => q(`select author_id, author_username from public.post_feed where id = $1`, [bobAnonPostId])))[0];
    assertEq(asStaff.author_username, 'bob');
  });

  await run('comments: insert, count sync, delete own decrements, anon comment masked', async () => {
    const c = await tx('authenticated', users.carol, async () =>
      (await q(`insert into public.comments (post_id, author_id, content) values ($1, $2, 'nice post') returning id`, [bobPostId, users.carol]))[0]
    );
    assertEq((await q(`select comment_count from public.posts where id = $1`, [bobPostId]))[0].comment_count, 1);
    const anonComment = await tx('authenticated', users.bob, async () =>
      (await q(`insert into public.comments (post_id, author_id, content, is_anonymous) values ($1, $2, 'anon reply', true) returning id`, [bobPostId, users.bob]))[0]
    );
    assertEq((await q(`select comment_count from public.posts where id = $1`, [bobPostId]))[0].comment_count, 2);
    const asCarol = (await tx('authenticated', users.carol, async () => q(`select author_id, author_name from public.comment_feed where id = $1`, [anonComment.id])))[0];
    assertEq(asCarol.author_id, null);
    assert(/^匿名同学 #/.test(asCarol.author_name));

    // carol cannot delete bob's anonymous comment (0 rows)
    const del = await tx('authenticated', users.carol, async () => ({ cnt: (await q(`with d as (delete from public.comments where id = $1 returning 1) select count(*)::int as cnt from d`, [anonComment.id]))[0].cnt }));
    assertEq(del.cnt, 0);
    assertEq((await q(`select comment_count from public.posts where id = $1`, [bobPostId]))[0].comment_count, 2);
    // bob deletes own comment → count 2 → 1 (carol's comment remains)
    await tx('authenticated', users.bob, async () => { await q(`delete from public.comments where id = $1`, [anonComment.id]); });
    assertEq((await q(`select comment_count from public.posts where id = $1`, [bobPostId]))[0].comment_count, 1);
    // carol deletes own comment → count 1 → 0
    await tx('authenticated', users.carol, async () => { await q(`delete from public.comments where id = $1`, [c.id]); });
    assertEq((await q(`select comment_count from public.posts where id = $1`, [bobPostId]))[0].comment_count, 0);
  });

  await run('sensitive word trigger blocks post / comment / message', async () => {
    await expectError('authenticated', users.bob, async () => {
      await q(`insert into public.posts (board_id, author_id, content) values ($1, $2, '有没有人代考')`, [boards['campus-life'].id, users.bob]);
    }, /敏感词/);
    await expectError('authenticated', users.bob, async () => {
      await q(`insert into public.comments (post_id, author_id, content) values ($1, $2, '出售代考答案')`, [bobPostId, users.bob]);
    }, /敏感词/);
    await expectError('authenticated', users.bob, async () => {
      await q(`insert into public.messages (sender_id, receiver_id, content) values ($1, $2, '要赌博吗')`, [users.bob, users.carol]);
    }, /敏感词/);
  });

  await run('poll: create options, vote, change vote, aggregate RPC, privacy of votes', async () => {
    bobPollPostId = await tx('authenticated', users.bob, async () => {
      const post = (await q(`insert into public.posts (board_id, author_id, content) values ($1, $2, '投票：周五加自习吗') returning id`, [boards['campus-life'].id, users.bob]))[0];
      const o1 = (await q(`insert into public.poll_options (post_id, text, ord) values ($1, '要', 0) returning id`, [post.id]))[0];
      const o2 = (await q(`insert into public.poll_options (post_id, text, ord) values ($1, '不要', 1) returning id`, [post.id]))[0];
      return { postId: post.id, o1: o1.id, o2: o2.id };
    });

    // carol votes o1
    await tx('authenticated', users.carol, async () => {
      await q(`select public.vote_poll($1, $2)`, [bobPollPostId.postId, bobPollPostId.o1]);
    });
    // carol changes to o2, bob votes o1
    await tx('authenticated', users.carol, async () => {
      await q(`select public.vote_poll($1, $2)`, [bobPollPostId.postId, bobPollPostId.o2]);
    });
    await tx('authenticated', users.bob, async () => {
      await q(`select public.vote_poll($1, $2)`, [bobPollPostId.postId, bobPollPostId.o1]);
    });

    const poll = await tx('authenticated', users.carol, async () => q(`select option_id, label, votes, mine from public.get_poll($1) order by ord`, [bobPollPostId.postId]));
    assertEq(poll.map((r) => r.label), ['要', '不要']);
    assertEq(poll.map((r) => r.votes), [1, 1]);
    assertEq(poll.map((r) => r.mine), [false, true]);

    // carol only sees her own vote row
    const votesSeen = await tx('authenticated', users.carol, async () => q(`select user_id from public.poll_votes where post_id = $1`, [bobPollPostId.postId]));
    assertEq(votesSeen.length, 1);
    assertEq(votesSeen[0].user_id, users.carol);

    // voting for an option of another poll fails
    await expectError('authenticated', users.carol, async () => {
      await q(`select public.vote_poll($1, $2)`, [bobPostId, bobPollPostId.o1]);
    }, /选项无效/);

    // anon cannot execute vote_poll (execute revoked from public)
    await expectError('anon', null, async () => {
      await q(`select public.vote_poll($1, $2)`, [bobPollPostId.postId, bobPollPostId.o1]);
    }, /permission denied/i);

    // friend view shows has_poll
    const feed = (await q(`select has_poll from public.post_feed where id = $1`, [bobPollPostId.postId]))[0];
    assertEq(feed.has_poll, true);
  });

  await run('author can soft-delete own post but not restore it; staff can restore and pin', async () => {
    await tx('authenticated', users.bob, async () => {
      await q(`update public.posts set status = 'removed' where id = $1`, [bobPollPostId.postId]);
    });
    assertEq((await q(`select status from public.posts where id = $1`, [bobPollPostId.postId]))[0].status, 'removed');
    await tx('authenticated', users.bob, async () => {
      await q(`update public.posts set status = 'published' where id = $1`, [bobPollPostId.postId]);
    });
    assertEq((await q(`select status from public.posts where id = $1`, [bobPollPostId.postId]))[0].status, 'removed');
    // carol cannot see removed post
    const asCarol = await tx('authenticated', users.carol, async () => q(`select id from public.post_feed where id = $1`, [bobPollPostId.postId]));
    assertEq(asCarol.length, 0);
    // staff restores + pins
    await tx('authenticated', users.admin, async () => {
      await q(`update public.posts set status = 'published', is_pinned = true where id = $1`, [bobPollPostId.postId]);
    });
    const row = (await q(`select status, is_pinned from public.posts where id = $1`, [bobPollPostId.postId]))[0];
    assertEq(row.status, 'published');
    assertEq(row.is_pinned, true);
  });

  await run('messages: participants + staff only, read_at only, conversations RPC + unread count', async () => {
    const m = await tx('authenticated', users.bob, async () =>
      (await q(`insert into public.messages (sender_id, receiver_id, content) values ($1, $2, 'hi carol') returning id`, [users.bob, users.carol]))[0]
    );
    const seenCarol = await tx('authenticated', users.carol, async () => q(`select id from public.messages where id = $1`, [m.id]));
    assertEq(seenCarol.length, 1);
    const seenDave = await tx('authenticated', users.dave, async () => q(`select id from public.messages where id = $1`, [m.id]));
    assertEq(seenDave.length, 0);
    const seenStaff = await tx('authenticated', users.admin, async () => q(`select id from public.messages where id = $1`, [m.id]));
    assertEq(seenStaff.length, 1);

    // carol cannot rewrite content, only read_at sticks
    await tx('authenticated', users.carol, async () => {
      await q(`update public.messages set content = 'HACKED', read_at = now() where id = $1`, [m.id]);
    });
    const after = (await q(`select content, read_at from public.messages where id = $1`, [m.id]))[0];
    assertEq(after.content, 'hi carol');
    assert(after.read_at, 'read_at not updated');

    // bob sends another; carol unread = 1
    await tx('authenticated', users.bob, async () => {
      await q(`insert into public.messages (sender_id, receiver_id, content) values ($1, $2, 'ping again')`, [users.bob, users.carol]);
    });

    const convs = await tx('authenticated', users.carol, async () => ({
      conv: await q(`select peer_username, last_content, unread from public.get_my_conversations()`),
      unread: (await q(`select public.get_unread_count() as n`))[0].n,
    }));
    assertEq(convs.conv.length, 1);
    assertEq(convs.conv[0].peer_username, 'bob');
    assertEq(convs.conv[0].last_content, 'ping again');
    assertEq(convs.conv[0].unread, 1);
    assertEq(convs.unread, 1);

    // carol cannot message herself (check constraint)
    await expectError('authenticated', users.carol, async () => {
      await q(`insert into public.messages (sender_id, receiver_id, content) values ($1, $2, 'self')`, [users.carol, users.carol]);
    }, /violates check constraint/i);
  });

  await run('reports: insert by user, visible to reporter/staff only, staff resolves', async () => {
    const rep = await tx('authenticated', users.bob, async () =>
      (await q(`insert into public.reports (target_type, target_id, reporter_id, reason) values ('post', $1, $2, '垃圾广告') returning id`, [bobPostId, users.bob]))[0]
    );
    const seenCarol = await tx('authenticated', users.carol, async () => q(`select id from public.reports where id = $1`, [rep.id]));
    assertEq(seenCarol.length, 0);
    const seenStaff = await tx('authenticated', users.admin, async () => q(`select id from public.reports where id = $1`, [rep.id]));
    assertEq(seenStaff.length, 1);
    await tx('authenticated', users.admin, async () => {
      await q(`update public.reports set status = 'resolved', handled_by = $1, handled_at = now() where id = $2`, [users.admin, rep.id]);
    });
    assertEq((await q(`select status from public.reports where id = $1`, [rep.id]))[0].status, 'resolved');
  });

  await run('ban flow: banned user cannot post/comment/like; admin unbans', async () => {
    await tx('authenticated', users.admin, async () => {
      await q(`update public.profiles set banned_until = now() + interval '7 days', ban_reason = '测试封禁' where id = $1`, [users.bob]);
    });
    await expectError('authenticated', users.bob, async () => {
      await q(`insert into public.posts (board_id, author_id, content) values ($1, $2, 'banned post')`, [boards['campus-life'].id, users.bob]);
    }, /row-level security/i);
    await expectError('authenticated', users.bob, async () => {
      await q(`insert into public.post_likes (post_id, user_id) values ($1, $2)`, [bobPostId, users.bob]);
    }, /row-level security/i);
    await tx('authenticated', users.admin, async () => {
      await q(`update public.profiles set banned_until = null, ban_reason = null where id = $1`, [users.bob]);
    });
    await tx('authenticated', users.bob, async () => {
      await q(`insert into public.posts (board_id, author_id, content) values ($1, $2, 'unbanned post')`, [boards['campus-life'].id, users.bob]);
    });
  });

  await run('pending (noemail) account blocked until approved; service_role can approve via guard', async () => {
    await expectError('authenticated', users.alice, async () => {
      await q(`insert into public.posts (board_id, author_id, content) values ($1, $2, 'pending post')`, [boards['campus-life'].id, users.alice]);
    }, /row-level security/i);
    await tx('service_role', null, async () => {
      await q(`update public.profiles set approved = true, apply_note = null where id = $1`, [users.alice]);
    });
    assertEq((await q(`select approved from public.profiles where id = $1`, [users.alice]))[0].approved, true);
    await tx('authenticated', users.alice, async () => {
      await q(`insert into public.posts (board_id, author_id, content) values ($1, $2, 'approved post')`, [boards['campus-life'].id, users.alice]);
    });
  });

  await run('admin management: role change, sensitive words, boards (anon/regular denied)', async () => {
    await tx('authenticated', users.admin, async () => {
      await q(`update public.profiles set role = 'mod' where id = $1`, [users.carol]);
    });
    assertEq((await q(`select role from public.profiles where id = $1`, [users.carol]))[0].role, 'mod');
    // mod cannot change roles (is_admin false → guard resets)
    await tx('authenticated', users.carol, async () => {
      await q(`update public.profiles set role = 'admin' where id = $1`, [users.dave]);
    });
    assertEq((await q(`select role from public.profiles where id = $1`, [users.dave]))[0].role, 'user');
    // mod cannot insert sensitive word
    await expectError('authenticated', users.carol, async () => {
      await q(`insert into public.sensitive_words (word) values ('测试词')`);
    }, /row-level security/i);
    await tx('authenticated', users.admin, async () => {
      await q(`insert into public.sensitive_words (word) values ('测试词')`);
      await q(`insert into public.boards (slug, name, description, sort_order) values ('test-board', '测试板块', 'desc', 99)`);
    });
    assert((await q(`select 1 from public.sensitive_words where word = '测试词'`)).length === 1);
    assertEq((await q(`select count(*)::int as c from public.boards where slug = 'test-board'`))[0].c, 1);
    // non-admin cannot create boards
    await expectError('authenticated', users.bob, async () => {
      await q(`insert into public.boards (slug, name) values ('hack-board', 'Hack')`);
    }, /row-level security/i);
    await tx('authenticated', users.admin, async () => {
      await q(`update public.profiles set role = 'user' where id = $1`, [users.carol]);
    });
  });

  await run('RPCs: is_username_available, site_stats, get_board_overview, admin_stats', async () => {
    const a = await tx('anon', null, async () => q(`select public.is_username_available('Bob') as taken, public.is_username_available('new_user') as free, public.is_username_available('bad name') as bad`));
    assertEq(a[0].taken, false);
    assertEq(a[0].free, true);
    assertEq(a[0].bad, false);

    const stats = await tx('anon', null, async () => q(`select public.site_stats() as s`));
    assert(stats[0].s.posts >= 1 && stats[0].s.users >= 3, 'site_stats wrong: ' + JSON.stringify(stats[0].s));

    const boards2 = await tx('anon', null, async () => q(`select slug, post_count from public.get_board_overview() where kind = 'forum'`));
    assert(boards2.find((b) => b.slug === 'campus-life' && b.post_count >= 1), 'board overview wrong');

    await expectError('authenticated', users.bob, async () => {
      await q(`select public.admin_stats()`);
    }, /无权限/);

    const adminStats = await tx('authenticated', users.admin, async () => (await q(`select public.admin_stats() as s`))[0].s);
    assert(typeof adminStats.pending_apps === 'number' && typeof adminStats.open_reports === 'number', 'admin_stats shape');
  });

  await run('storage policies: own folder insert allowed, other folder denied, anon/others cannot list', async () => {
    await tx('authenticated', users.bob, async () => {
      await q(`insert into storage.objects (bucket_id, name) values ('media', $1)`, [`${users.bob}/pic1.webp`]);
    });
    await expectError('authenticated', users.carol, async () => {
      await q(`insert into storage.objects (bucket_id, name) values ('media', $1)`, [`${users.bob}/evil.webp`]);
    }, /row-level security/i);
    const seenAnon = await tx('anon', null, async () => q(`select id from storage.objects where bucket_id = 'media'`));
    assertEq(seenAnon.length, 0);
    const seenOther = await tx('authenticated', users.carol, async () => q(`select id from storage.objects where bucket_id = 'media'`));
    assertEq(seenOther.length, 0);
    const seenOwn = await tx('authenticated', users.bob, async () => q(`select id from storage.objects where bucket_id = 'media'`));
    assert(seenOwn.length >= 1, 'owner should read own folder');
  });

  await run('admin ext: site_settings public read / admin-only write; admin_logs staff-only', async () => {
    const s = await tx('anon', null, async () => q(`select key, value from public.site_settings order by key`));
    assert(s.some((r) => r.key === 'announcement' && typeof r.value === 'string'), 'settings seed missing');
    await expectError('authenticated', users.bob, async () => {
      await q(`insert into public.site_settings (key, value) values ('hack', to_jsonb('x'::text))`);
    }, /permission denied|row-level security/i);
    await tx('authenticated', users.admin, async () => {
      await q(`select public.admin_save_settings($1::jsonb)`, [JSON.stringify([{ key: 'home_tagline', value: '测试副标题' }])]);
      await q(`insert into public.admin_logs (actor_id, action, detail) values ($1, '测试操作', '详情')`, [users.admin]);
    });
    const seenByUser = await tx('authenticated', users.bob, async () => q(`select id from public.admin_logs`));
    assertEq(seenByUser.length, 0);
    const seenByStaff = await tx('authenticated', users.admin, async () => q(`select action from public.admin_logs where action = '测试操作'`));
    assertEq(seenByStaff.length, 1);
    await expectError('authenticated', users.bob, async () => {
      await q(`insert into public.admin_logs (actor_id, action) values ($1, '越权')`, [users.bob]);
    }, /row-level security/i);
    const st = await tx('authenticated', users.admin, async () => (await q(`select public.admin_stats() as s`))[0].s);
    assert(typeof st.removed_posts === 'number' && typeof st.sensitive_words === 'number', 'extended admin_stats fields missing');
  });

  await run('guard_profile: private class/student hidden from others, staff read; display_name unique; banned cannot upload', async () => {
    const uRows = await q(
      `insert into auth.users (email, raw_user_meta_data) values ('grade@example.com', $1) returning id`,
      [JSON.stringify({ username: 'grade1', display_name: 'GradeOne', class_name: '高一(3)班', student_no: '20260301' })]
    );
    const gid = uRows[0].id;
    const own = await tx('authenticated', gid, async () => q(`select class_name, student_no from public.profile_private where id = $1`, [gid]));
    assertEq(own[0].class_name, '高一(3)班');
    assertEq(own[0].student_no, '20260301');
    const other = await tx('authenticated', users.bob, async () => q(`select class_name from public.profile_private where id = $1`, [gid]));
    assertEq(other.length, 0);
    const staff = await tx('authenticated', users.admin, async () => q(`select class_name, student_no from public.profile_private where id = $1`, [gid]));
    assertEq(staff[0].student_no, '20260301');

    const avail = await tx('anon', null, async () => q(`select public.is_display_name_available('gradeone') as taken, public.is_display_name_available('FRESHNAME') as free`));
    assertEq(avail[0].taken, false);
    assertEq(avail[0].free, true);

    let dupErr = false;
    try {
      await q(`insert into auth.users (email, raw_user_meta_data) values ('dup@example.com', $1)`, [JSON.stringify({ username: 'dupname1', display_name: 'gradeone' })]);
    } catch (e) { dupErr = /duplicate key/i.test(e.message); }
    assert(dupErr, 'duplicate display_name should fail');

    await tx('authenticated', users.admin, async () => {
      await q(`update public.profiles set banned_until = now() + interval '1 day', ban_reason = 'x' where id = $1`, [gid]);
    });
    await expectError('authenticated', gid, async () => {
      await q(`insert into storage.objects (bucket_id, name) values ('media', $1)`, [`${gid}/x.webp`]);
    }, /row-level security/i);
    await tx('authenticated', users.admin, async () => {
      await q(`update public.profiles set banned_until = null, ban_reason = null where id = $1`, [gid]);
    });
  });

  await run('v3: boards adjusted, owner flag exposed, auth_rate_limits service-only', async () => {
    const order = await q(`select slug from public.boards where kind = 'forum' and is_active = true order by sort_order, id`);
    assertEq(order[0].slug, 'huayou');
    assert(order.some((b) => b.slug === 'qingtou-yihua') && !order.some((b) => b.slug === 'market'), 'board list wrong: ' + JSON.stringify(order.map((b) => b.slug)));

    await tx('authenticated', users.admin, async () => {
      await q(`update public.profiles set is_owner = true where id = $1`, [users.admin]);
    });
    const notOwner = await tx('anon', null, async () => q(`select author_is_owner from public.post_feed where id = $1`, [bobPostId]));
    assertEq(notOwner[0].author_is_owner, false);

    let denied = false;
    try {
      await tx('authenticated', users.bob, async () => { await q(`select * from public.auth_rate_limits`); });
    } catch (e) { denied = /permission denied/i.test(e.message); }
    assert(denied, 'auth_rate_limits should not be readable by authenticated');
  });

  await run('hardening: profiles column whitelist, get_my_profile, admin_profiles, anon select revoked', async () => {
    const pub = await tx('anon', null, async () => q(`select username, display_name, role, is_owner from public.profiles limit 1`));
    assert(pub.length >= 1, 'public cols should be readable');
    await expectError('anon', null, async () => {
      await q(`select apply_note from public.profiles limit 1`);
    }, /permission denied/i);
    await expectError('anon', null, async () => {
      await q(`select banned_until from public.profiles limit 1`);
    }, /permission denied/i);

    const mine = await tx('authenticated', users.bob, async () => (await q(`select public.get_my_profile() as p`))[0].p);
    assert(mine && mine.username === 'bob' && typeof mine.approved === 'boolean', 'get_my_profile shape: ' + JSON.stringify(mine));

    await tx('authenticated', users.admin, async () => {
      await q(`update public.profiles set banned_until = now() + interval '1 day', ban_reason = '私密原因' where id = $1`, [users.bob]);
    });
    const asBob = await tx('authenticated', users.bob, async () => q(`select id from public.admin_profiles`));
    assertEq(asBob.length, 0);
    const asAdmin = await tx('authenticated', users.admin, async () => q(`select id, ban_reason, class_name from public.admin_profiles where id = $1`, [users.bob]));
    assertEq(asAdmin[0].ban_reason, '私密原因');
    await tx('authenticated', users.admin, async () => {
      await q(`update public.profiles set banned_until = null, ban_reason = null where id = $1`, [users.bob]);
    });

    await expectError('authenticated', users.bob, async () => {
      await q(`select public.admin_save_settings($1::jsonb)`, [JSON.stringify([{ key: 'home_tagline', value: 'x' }])]);
    }, /无权限/);
    await tx('authenticated', users.admin, async () => {
      await q(`select public.admin_save_settings($1::jsonb)`, [JSON.stringify([{ key: 'home_tagline', value: '管理员改的' }])]);
    });
    const saved = await tx('anon', null, async () => q(`select value from public.site_settings where key = 'home_tagline'`));
    assertEq(saved[0].value, '管理员改的');
    await expectError('authenticated', users.bob, async () => {
      await q(`insert into public.site_settings (key, value) values ('hack2', to_jsonb('x'::text))`);
    }, /permission denied|row-level security/i);

    await expectError('anon', null, async () => q(`select word from public.sensitive_words limit 1`), /permission denied/i);
    await expectError('anon', null, async () => q(`select updated_by from public.site_settings limit 1`), /permission denied/i);
  });

  console.log(results.join('\n'));
  console.log(`\n${results.length - failures} passed, ${failures} failed`);
  if (failures) process.exitCode = 1;
}

main().catch((e) => { console.error('FATAL', e); process.exit(1); }).finally(() => db.close());
