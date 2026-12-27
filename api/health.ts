import app from '../backend/src/index.js';
export default function handler(req:any,res:any){req.url='/health';return app(req,res);}
