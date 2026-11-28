// Runs the Express app on your PC: npm run dev  ->  http://localhost:3002
const app = require('./app');

const PORT = Number(process.env.PORT) || 3002;

app.listen(PORT, () => {
  console.log(`EventHub events-catalogue API listening on http://localhost:${PORT}`);
});
