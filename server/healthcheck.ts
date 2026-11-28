const port = Number(process.env.PORT) || 3000;

async function main(): Promise<void> {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) {
      process.exit(1);
    }
    process.exit(0);
  } catch {
    process.exit(1);
  }
}

main();
