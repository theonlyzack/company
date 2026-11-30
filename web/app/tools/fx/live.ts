'use client'
import {useEffect,useState} from 'react'

export type Candle={t:number;o:number;h:number;l:number;c:number;trades:number}
type WireCandle={symbol:string;interval:number;interval_begin:string;open:number;high:number;low:number;close:number;trades:number}

export function mergeCandles(history:Candle[],updates:Candle[]){
 if(!updates.length)return history
 const byTime=new Map(history.map(b=>[b.t,b]))
 for(const bar of updates){
   const old=byTime.get(bar.t)
   if(!old||bar.trades>=old.trades)byTime.set(bar.t,bar)
 }
 return [...byTime.values()].sort((a,b)=>a.t-b.t).slice(-96)
}

export function useLiveCandles(pair:string,enabled:boolean){
 const [bars,setBars]=useState<Candle[]>([]),[status,setStatus]=useState('Connecting to live feed')
 useEffect(()=>{
   if(!enabled)return
   let stopped=false, socket:WebSocket|undefined, retry:ReturnType<typeof setTimeout>, watchdog:ReturnType<typeof setTimeout>, delay=1000
   const symbol=pair.includes('/')?pair:pair.slice(0,3)+'/'+pair.slice(3)
   function connect(){
     const ws=new WebSocket('wss://ws.kraken.com/v2')
     socket=ws
     const arm=()=>{clearTimeout(watchdog);watchdog=setTimeout(()=>ws.close(),20000)}
     arm()
     ws.onopen=()=>{ws.send(JSON.stringify({method:'subscribe',params:{channel:'ohlc',symbol:[symbol],interval:5,snapshot:true}}));arm()}
     ws.onmessage=event=>{
       if(stopped)return
       arm()
       let data
       try{data=JSON.parse(event.data)}catch{return}
       if(data.success===false){ws.close();return}
       if(data.channel!=='ohlc'||!Array.isArray(data.data))return
       const updates:Candle[]=data.data.filter((b:WireCandle)=>b.symbol===symbol&&b.interval===5).map((b:WireCandle)=>({t:Date.parse(b.interval_begin)/1000,o:b.open,h:b.high,l:b.low,c:b.close,trades:b.trades})).filter((b:Candle)=>Object.values(b).every(Number.isFinite)&&Math.min(b.o,b.h,b.l,b.c)>0)
       if(updates.length){setBars(prev=>mergeCandles(prev,updates));setStatus('Live trade feed connected');delay=1000}
     }
     ws.onerror=()=>ws.close()
     ws.onclose=()=>{clearTimeout(watchdog);if(!stopped){setStatus('Live feed reconnecting · 15-second price refresh');retry=setTimeout(connect,delay);delay=Math.min(30000,delay*2)}}
   }
   connect()
   return()=>{stopped=true;clearTimeout(retry);clearTimeout(watchdog);socket?.close()}
 },[pair,enabled])
 return {bars,status}
}
