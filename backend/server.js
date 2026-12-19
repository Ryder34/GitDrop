import express from 'express';
import authRoutes from './routes/auth.js';
import repoRoute from './routes/repos.js';
import treeRoute from './routes/tree.js';
import fsRoute from './routes/fs.js';
import uploadRoute from './routes/upload.js';
import planRoute from './routes/plan.js';
import releaseRoute from './routes/release.js';
import browseRoute from './routes/browse.js';
import progressRoute from './routes/progress.js';

const app = express();
app.use(express.json({limit:'10mb'}));

app.get('/api/status', (req, res) => {
  res.json({ message: 'backend is running' })
});

app.use('/api/auth',authRoutes);
app.use('/api/repos',repoRoute);
app.use('/api/tree',treeRoute);
app.use('/api/fs',fsRoute);
app.use('/api/upload',uploadRoute);
app.use('/api/plan',planRoute);
app.use('/api/release',releaseRoute);
app.use('/api/browse',browseRoute);
app.use('/api/progress', progressRoute);

// Keep API errors JSON even when express.json rejects a bad or oversized body.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request is too large' });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  console.error(err);
  res.status(500).json({ error: 'Server error' });
});

app.listen(7317, '127.0.0.1', () => {
  console.log('Server running on http://127.0.0.1:7317')
});
