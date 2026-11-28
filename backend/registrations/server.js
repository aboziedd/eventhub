// Runs the Express app on your PC: npm run dev  ->  http://localhost:3003
const app = require('./app');

const PORT = Number(process.env.PORT) || 3003;

app.listen(PORT, () => {
  console.log(`EventHub registrations API listening on http://localhost:${PORT}`);
});
