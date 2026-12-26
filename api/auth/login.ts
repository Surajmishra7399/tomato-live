import app from '../../backend/src/index.js';

export default function handler(req: any, res: any) {
  req.url = '/api/auth/login';
  return app(req, res);
}
