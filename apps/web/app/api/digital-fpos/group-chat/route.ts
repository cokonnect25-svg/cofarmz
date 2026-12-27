import { enqueueWhatsAppEvent } from '@/lib/whatsapp';
import sql from '@/app/api/utils/sql';
import { NextResponse } from 'next/server';
import { requireActor, canReviewFpos, fpoError, FpoError } from '@/lib/fpo-access';
export const dynamic='force-dynamic';
const headers={'Cache-Control':'private, no-store'};
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export async function GET(request:Request){
  try{
    const actor=await requireActor(request);
    const params=new URL(request.url).searchParams;
    const fpoId=params.get('fpoId');
    const offset=Number(params.get('offset')||0);
    const view=params.get('view') || 'messages';
    if(!fpoId||!uuid.test(fpoId)||!Number.isSafeInteger(offset)||offset<0||!['messages','members','media'].includes(view))throw new FpoError('Valid group and offset required');
    const [group]=await sql`SELECT id FROM farmer_groups WHERE digital_fpo_id=${fpoId} AND (${canReviewFpos(actor.role)} OR can_receive_fpo_message(${actor.id},id))`;
    if(!group)throw new FpoError('Only farmers tagged to this active FPO can access its group',403);
    if(view==='members'){
      const members=await sql`SELECT u.id,u.name,u.image FROM farmer_fpo_assignments a JOIN "user" u ON u.id=a.farmer_id
        WHERE a.group_id=${group.id} AND u.role='farmer' AND (${canReviewFpos(actor.role)} OR can_receive_fpo_message(u.id,a.group_id))
        ORDER BY LOWER(u.name),u.id LIMIT 500`;
      return NextResponse.json({members},{headers});
    }
    if(view==='media'){
      const media=await sql`SELECT m.id,m.media_url,m.media_type,m.file_name,m.file_size,m.body,m.created_at,m.sender_id,u.name AS sender_name
        FROM fpo_group_chat m JOIN "user" u ON u.id=m.sender_id
        WHERE m.group_id=${group.id} AND m.media_url IS NOT NULL
        ORDER BY m.created_at DESC,m.id DESC LIMIT 200`;
      return NextResponse.json({media},{headers});
    }
    const rows=await sql`SELECT m.id,m.body,m.media_url,m.media_type,m.file_name,m.file_size,m.created_at,m.sender_id,u.name AS sender_name, u.role AS sender_role
      FROM fpo_group_chat m JOIN "user" u ON u.id=m.sender_id
      WHERE m.group_id=${group.id} AND (${canReviewFpos(actor.role)} OR can_receive_fpo_message(${actor.id},m.group_id))
      ORDER BY m.created_at DESC,m.id DESC LIMIT 51 OFFSET ${offset}`;
    return NextResponse.json({messages:rows.slice(0,50),next:rows.length>50?offset+50:null},{headers});
  }catch(e){return fpoError(e);}
}
export async function POST(request:Request){
  try{
    const actor=await requireActor(request);
    const input=await request.json();
    if(!input||typeof input.fpoId!=='string'||!uuid.test(input.fpoId))throw new FpoError('Valid FPO required');
    const body=typeof input.body==='string'?input.body.trim():'';
    const mediaUrl=typeof input.mediaUrl==='string'?input.mediaUrl.trim():'';
    const mediaType=input.mediaType==='image'||input.mediaType==='video'?input.mediaType:null;
    const fileName=typeof input.fileName==='string'?input.fileName.trim().slice(0,255):null;
    const fileSize=Number.isSafeInteger(input.fileSize)&&input.fileSize>0?input.fileSize:null;
    if(body.length>5000||(!body&&!mediaUrl))throw new FpoError('Enter a message or attach an image or video');
    if(mediaUrl){
      let parsed:URL;
      try{parsed=new URL(mediaUrl);}catch{throw new FpoError('A valid media URL is required');}
      if(parsed.protocol!=='https:'||!mediaType)throw new FpoError('A secure image or video attachment is required');
    }
    const storedBody=body||(mediaType==='video'?'Video':'Photo');
    const [message]=await sql`INSERT INTO fpo_group_chat(group_id,sender_id,body,media_url,media_type,file_name,file_size)
      SELECT g.id,${actor.id},${storedBody},${mediaUrl||null},${mediaUrl?mediaType:null},${mediaUrl?fileName:null},${mediaUrl?fileSize:null} FROM farmer_groups g JOIN digital_fpos f ON f.id=g.digital_fpo_id
      WHERE g.digital_fpo_id=${input.fpoId} AND f.status='active' AND (${canReviewFpos(actor.role)} OR can_receive_fpo_message(${actor.id},g.id)) RETURNING id, group_id`;
    if(!message)throw new FpoError('Only farmers tagged to this active FPO can send group messages',403);
    await enqueueWhatsAppEvent('fpo_group_update', `chat:${message.id}`, {}, {groupId:message.group_id, excludeUserId:actor.id});
    return NextResponse.json({success:true},{status:201,headers});
  }catch(e){return fpoError(e);}
}
