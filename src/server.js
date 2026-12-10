// Legacy entry point: load .env first so RIDES_AUTH_MODE is available everywhere.
import 'dotenv/config';

import app from './app.js';

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
