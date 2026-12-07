import { enqueueWhatsAppEvent } from '@/lib/whatsapp';
import sql from '@/app/api/utils/sql';
import { NextResponse } from 'next/server';
import { sendPushToFollowers } from '@/app/api/utils/push';
import { isPostPhotoSource } from '@/lib/post-photo';

export const dynamic = 'force-dynamic';

async function ensureSchema() {
  await sql`CREATE TABLE IF NOT EXISTS profile_posts (
    id SERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    content TEXT NOT NULL,
    image_url TEXT,
    audience VARCHAR(20) NOT NULL DEFAULT 'everyone',
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS profile_posts_user_created_idx ON profile_posts(user_id, created_at DESC)`;
  await sql`CREATE TABLE IF NOT EXISTS profile_post_likes (
    post_id INTEGER NOT NULL REFERENCES profile_posts(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT NOW(),
    PRIMARY KEY (post_id, user_id)
  )`;
  await sql`CREATE TABLE IF NOT EXISTS profile_post_comments (
    id SERIAL PRIMARY KEY,
    post_id INTEGER NOT NULL REFERENCES profile_posts(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    comment TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
  )`;
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const viewerId = params.get('viewerId');
  const userId = params.get('userId');
  const rawOffset = Number(params.get('offset') || 0);
  const offset = Number.isSafeInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 0;
  const requestedPageSize = Number(params.get('pageSize'));
  const paginated = Number.isInteger(requestedPageSize) && requestedPageSize >= 1 && requestedPageSize <= 50;
  const pageSize = paginated ? requestedPageSize : 50;
  const limit = paginated ? pageSize + 1 : pageSize;
  try {
    await ensureSchema();
    let viewerRole = '';
    if (viewerId) {
      const viewer = await sql`SELECT LOWER(COALESCE(role, '')) AS role, role_id FROM "user" WHERE id = ${viewerId} LIMIT 1`;
      viewerRole = viewer[0]?.role || (Number(viewer[0]?.role_id) === 1 ? 'farmer' : Number(viewer[0]?.role_id) === 2 ? 'buyer' : '');
    }
    const posts = await sql`
      SELECT p.id, p.user_id, p.content, p.image_url, p.audience, p.created_at, p.updated_at,
             u.name AS author_name, u.image AS author_image, u.location AS author_location,
             LOWER(COALESCE(u.role, '')) AS author_role,
             (SELECT COUNT(*)::int FROM profile_post_likes l WHERE l.post_id = p.id) AS likes,
             (SELECT COUNT(*)::int FROM profile_post_comments c WHERE c.post_id = p.id) AS comments,
             EXISTS(SELECT 1 FROM profile_post_likes l WHERE l.post_id = p.id AND l.user_id = ${viewerId || ''}) AS is_liked
      FROM profile_posts p
      JOIN "user" u ON u.id = p.user_id
      WHERE (${userId || ''} = '' OR p.user_id = ${userId || ''})
        AND (p.audience = 'everyone' OR p.audience = ${viewerRole} OR p.user_id = ${viewerId || ''})
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT ${limit} OFFSET ${offset}
    `;
    const photoOrigin = process.env.NODE_ENV === 'development'
      ? new URL(request.url).origin
      : process.env.NEXT_PUBLIC_BACKEND_URL || 'https://cofarmz-backend-866114557322.asia-south1.run.app';
    const page = posts.slice(0, pageSize).map(post => {
      if (typeof post.image_url !== 'string' || !isPostPhotoSource(post.image_url)) return post;
      const photoUrl = new URL('/api/posts/photo', photoOrigin);
      photoUrl.searchParams.set('src', post.image_url);
      return { ...post, image_url: photoUrl.href };
    });
    return NextResponse.json(paginated ? { posts: page, hasMore: posts.length > pageSize } : page);
  } catch (error: any) {
    console.error('Error fetching posts:', error);
    return NextResponse.json({ error: error?.message || 'Failed to fetch posts' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const userId = String(body.user_id || '').trim();
    const content = String(body.content || '').trim();
    const audience = ['everyone', 'farmer', 'buyer'].includes(body.audience) ? body.audience : 'everyone';
    if (!userId || !content) return NextResponse.json({ error: 'User and post text are required' }, { status: 400 });
    if (content.length > 3000) return NextResponse.json({ error: 'Post text must be 3000 characters or less' }, { status: 400 });
    await ensureSchema();
    const result = await sql`INSERT INTO profile_posts (user_id, content, image_url, audience) VALUES (${userId}, ${content}, ${body.image_url || null}, ${audience}) RETURNING *`;
    const creators = await sql`SELECT name FROM "user" WHERE id=${userId} LIMIT 1`;
    await enqueueWhatsAppEvent('followed_member_update', `posts:${result[0].id}`, {body:[creators[0]?.name || 'a CoFarmz member', 'a new post'],button:`posts?postId=${result[0].id}`}, {followersOf:userId});
    await sendPushToFollowers(userId, {
      title: `New post from ${creators[0]?.name || 'a member'}`,
      body: content.slice(0, 180),
      image: body.image_url || null,
      url: `/posts?postId=${result[0].id}`,
      tag: `followed-post-${result[0].id}`,
      data: { type: 'followed_post', postId: result[0].id },
    });
    return NextResponse.json(result[0], { status: 201 });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to create post' }, { status: 500 });
  }
}

export async function DELETE(request: Request) {
  const params = new URL(request.url).searchParams;
  const id = Number(params.get('id'));
  const userId = params.get('userId');
  if (!Number.isInteger(id) || !userId) return NextResponse.json({ error: 'Post and user are required' }, { status: 400 });
  try {
    await ensureSchema();
    const deleted = await sql`DELETE FROM profile_posts WHERE id = ${id} AND user_id = ${userId} RETURNING id`;
    if (!deleted.length) return NextResponse.json({ error: 'Post not found' }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || 'Failed to delete post' }, { status: 500 });
  }
}
