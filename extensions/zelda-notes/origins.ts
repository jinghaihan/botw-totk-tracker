export function allowedWebsite(url: string) {
  try {
    const parsed = new URL(url)
    return parsed.origin === 'https://botw-totk-tracker.netlify.app'
      || (parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname) && parsed.port === '5180')
  }
  catch { return false }
}
