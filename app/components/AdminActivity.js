'use client';
import {useEffect,useState} from 'react';
import {Badge,IconButton,Popover,Box,Typography,Button,Divider,Alert,SvgIcon} from '@mui/material';
const keyFor=id=>'gp-admin-activity-v1:'+id;
function read(key){try{return JSON.parse(localStorage.getItem(key)||'null')}catch{return null}}
function persist(key,value){try{localStorage.setItem(key,JSON.stringify(value))}catch{}}
export default function AdminActivity({onNavigate,disabled}){
 const [items,setItems]=useState([]),[anchor,setAnchor]=useState(null),[error,setError]=useState('');
 const [store,setStore]=useState(null);
 useEffect(()=>{
  let live=true,timer,controller,previous=null,key;
  async function poll(){
   controller=new AbortController();
   try{
    const res=await fetch('/api/admin/activity',{cache:'no-store',signal:controller.signal});
    if(!res.ok)throw Error('Activity unavailable.');
    const data=await res.json();if(!live)return;
    key=keyFor(data.account);if(!previous)previous=read(key)||{rooms:{},seen:[],items:[]};
    const nextRooms=Object.fromEntries(data.rooms.map(r=>[r.id,r.status]));
    const seen=new Set(previous.seen);const added=[];const now=new Date().toISOString();
    for(const r of data.reviews){if(!seen.has(r.id)){added.push({id:'review:'+r.id,room:r.contest_id,kind:'review',title:r.title,message:r.username+' submitted code for review',time:r.created_at,read:false});seen.add(r.id)}}
    for(const r of data.rooms){const old=previous.rooms[r.id];if(old&&old!==r.status)added.push({id:'room:'+r.id+':'+now,room:r.id,kind:'room',title:r.title,message:old+' → '+r.status,time:now,read:false});}
    // Keep read state from another interaction while the request was in flight.
    const saved=read(key);const prior=saved?.items||previous.items;
    previous={rooms:nextRooms,seen:[...seen],items:[...added,...prior].slice(0,200)};
    persist(key,previous);setStore(key);setItems(previous.items);setError('');
   }catch(e){if(live&&e.name!=='AbortError')setError('Unable to refresh activity. Retrying…');}
   finally{if(live)timer=setTimeout(poll,5000)}
  }
  poll();return()=>{live=false;clearTimeout(timer);controller?.abort()};
 },[]);
 function mark(id){const next=items.map(n=>!id||n.id===id?{...n,read:true}:n);setItems(next);if(store){const saved=read(store);if(saved)persist(store,{...saved,items:next})}}
 const count=items.filter(n=>!n.read).length;
 return <><IconButton aria-label={`Admin activity, ${count} unread`} onClick={e=>setAnchor(e.currentTarget)} color="primary"><Badge badgeContent={count} color="error" max={99}><SvgIcon><path d="M12 22a2 2 0 0 0 2-2h-4a2 2 0 0 0 2 2zm6-6v-5a6 6 0 0 0-5-5.92V4a1 1 0 0 0-2 0v1.08A6 6 0 0 0 6 11v5l-2 2v1h16v-1z"/></SvgIcon></Badge></IconButton><Popover open={Boolean(anchor)} anchorEl={anchor} onClose={()=>setAnchor(null)} anchorOrigin={{vertical:'bottom',horizontal:'right'}} transformOrigin={{vertical:'top',horizontal:'right'}} slotProps={{paper:{sx:{width:380,maxWidth:'calc(100vw - 24px)',maxHeight:'70vh',p:2}}}}><Box sx={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:1}}><Typography variant="h6">Admin activity</Typography><Button size="small" onClick={()=>mark(null)} disabled={!count}>Mark all read</Button></Box>{error&&<Alert severity="warning">{error}</Alert>}{!items.length&&<Typography color="text.secondary" sx={{py:2}}>No notifications yet.</Typography>}{items.map(n=><Box key={n.id}><Divider/><Button disabled={disabled} onClick={()=>{mark(n.id);setAnchor(null);onNavigate(n.room,n.kind)}} sx={{display:'block',width:'100%',textAlign:'left',p:1.5,bgcolor:n.read?'transparent':'action.selected',color:'text.primary'}}><Typography fontWeight={n.read?400:700}>{n.title}</Typography><Typography variant="body2">{n.message}</Typography><Typography variant="caption" color="text.secondary">{new Date(n.time).toLocaleString()}</Typography></Button></Box>)}</Popover></>;
}
