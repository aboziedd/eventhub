// Runs the Express app on your PC: npm run dev  ->  http://localhost:3001
const app = require('./app');

const PORT = Number(process.env.PORT) || 3001;

app.listen(PORT, () => {
  console.log(`EventHub identity API listening on http://localhost:${PORT}`);
});
