# Virus Scanning Implementation

**Status**: Implemented; live local scanning validated

**Last updated**: December 17, 2026, 10:06 AM EST

## Overview

The server-mediated upload pipeline submits location photos, avatars, and
banners to ClamAV before image processing or ImageKit storage. Actual protection
depends on a reachable scanner and current signatures. The existing default is
**fail open**: scanner unavailability permits uploads, not a clean verdict.

## Architecture

### Components

1. **`/src/lib/virus-scan.ts`** - Core scanning library
2. **`/src/app/api/photos/upload/route.ts`** - Shared upload/scanning pipeline
3. **`/src/app/api/locations/[id]/photos/[photoId]/confirm/route.ts`** -
   Scanning during the legacy direct-upload confirmation flow

### How It Works

```typescript
// 1. File is uploaded via FormData
const file = formData.get('photo') as File;

// 2. File is converted to buffer
const bytes = await file.arrayBuffer();
const buffer = Buffer.from(bytes);

// 3. Buffer is scanned for viruses
const scanResult = await scanFile(buffer, file.name);

// 4. Block an infection or a scan failure rejected by fail-closed mode
if (scanResult.isInfected) {
  return apiError('File failed security scan', 400, 'SECURITY_VIOLATION');
}

// 5. Non-blocked files proceed; scannerAvailable distinguishes a real scan
// from an unavailable scanner allowed by the existing fail-open policy.
const uploadResult = await uploadToImageKit({...});
```

## ClamAV Setup

### Local Development (macOS)

```bash
# Install ClamAV
brew install clamav

# After preparing your own configuration and writable database directory:
freshclam --config-file=/absolute/path/to/freshclam.conf --stdout
/opt/homebrew/opt/clamav/sbin/clamd \
  --config-file=/absolute/path/to/clamd.conf --foreground
```

Use the installed sample configuration files as a reference and remove their
`Example` directive. Set `DatabaseDirectory` in both files to the same owned
directory, `DatabaseMirror database.clamav.net` in the updater, and
`TCPAddr 127.0.0.1`, `TCPSocket 13310`, and `Foreground yes` in the temporary
daemon configuration. Set `DatabaseOwner` appropriately for the updater's user.
Keep temporary files outside the repository. This foreground setup does not
enable a startup service.

Verify a `PING` receives `PONG` on the selected port before testing. Do not expose
the unauthenticated ClamAV TCP port publicly; use an approved private connection
for deployed scanners.

### Local Development (Linux)

```bash
# Install ClamAV
sudo apt install clamav clamav-daemon

# Start daemon
sudo systemctl start clamav-daemon

# Verify status
sudo systemctl status clamav-daemon
```

### Production (Vercel)

**Option 1: External ClamAV Service**
```bash
# Use a managed ClamAV service (recommended)
# Set environment variables:
CLAMAV_HOST="your-clamav-service.com"
CLAMAV_PORT="3310"
```

**Option 2: Docker Container**
```bash
# Run ClamAV in a separate container
# Connect via internal network
CLAMAV_HOST="clamav-container"
CLAMAV_PORT="3310"
```

Neither example provisions a scanner or validates deployment connectivity.
Provisioning, signature updates, and failure-policy selection require separate
deployment approval. Local test success does not establish production coverage.

## Configuration

### Environment Variables

Add to `.env.local` (development) or Vercel Environment Variables (production):

```bash
# ClamAV Configuration
CLAMAV_HOST="localhost"           # ClamAV daemon host
CLAMAV_PORT="3310"                # ClamAV daemon port

# Optional: Fail Closed Mode
VIRUS_SCAN_FAIL_CLOSED="false"   # Set to "true" to reject unavailable scans

# Optional: Disable Scanning (NOT RECOMMENDED)
DISABLE_VIRUS_SCAN="false"       # Set to "true" to disable
```

### Fail Modes

**Fail Open (Default):**
- If ClamAV is unavailable, uploads are allowed
- Logs warning but doesn't block users
- No successful malware inspection occurred; do not treat the file as clean

**Fail Closed:**
```bash
VIRUS_SCAN_FAIL_CLOSED="true"
```
- If ClamAV is unavailable, uploads are rejected
- Requires a successful scan, with potential availability/UX impact
- Recommended for production

## File Types Covered

- **Location photos, avatars, and banners** use `/api/photos/upload`, including
  map-save, edit-location, and Snap & Save uploads.
- The legacy direct-upload confirmation path scans the downloaded file before
  accepting its pending photo record. Unlike the server-mediated route, that
  object has already reached storage before confirmation.
- Image content moderation is not a replacement for antivirus scanning.

## Logging

All scan operations are logged:

```typescript
// Clean file
✅ [Virus Scan] CLEAN: avatar-123.jpg

// Infected file
🚨 [Virus Scan] INFECTED: malware.jpg - Viruses: Win.Test.EICAR_HDB-1

// Scanner unavailable (fail open)
⚠️ [Virus Scan] ALLOWED avatar.jpg - Scanner unavailable (fail-open mode)

// Scanner unavailable (fail closed)
🚫 [Virus Scan] REJECTED avatar.jpg - Scanner unavailable (fail-closed mode)
```

## Testing

### Automated and live local checks

Ordinary focused tests do not require a daemon:

```bash
npx vitest run src/lib/__tests__/virusScan.test.ts \
  src/app/api/photos/upload/route.test.ts \
  'src/app/api/locations/[id]/photos/[photoId]/confirm/__tests__/confirm.test.ts'
```

With an explicitly prepared temporary loopback daemon:

```bash
CLAMAV_TEST_PORT=13310 npx vitest run \
  src/lib/__tests__/virusScan.test.ts \
  src/app/api/photos/upload/route.test.ts \
  'src/app/api/locations/[id]/photos/[photoId]/confirm/__tests__/confirm.test.ts'
```

The two live cases force the scanner host to `127.0.0.1`, enable scanning, and
use fail-closed mode for those tests only. They are skipped when the test port
is absent; skipped cases are **not** successful live validation.

These cases use the real scanner but mock authentication, database writes, and
ImageKit storage. One scans a real generated JPEG before mocked storage. The
other submits the harmless standard EICAR test string in memory and verifies
HTTP 400/`SECURITY_VIOLATION`, security logging, and no staging/storage call.
Do not upload the test string to a real CDN.

On December 17, 2026, 29 focused tests passed with both live cases enabled,
along with TypeScript, targeted ESLint, and the production build. ClamAV 1.5.5
used official main/daily/bytecode database versions 63/28214/339; `sigtool --info`
verified all three digital signatures. The updater emitted `NULL X509 store`
messages despite completing successfully; no TLS verification was disabled.
Investigate updater/packaging warnings in the intended environment rather than
treating this one successful download as ongoing update-service validation.

The temporary daemon, signatures, and configuration were removed afterward.
The approved Homebrew installation remains; no startup service or application
environment setting was changed.

### Test Scanner Status

```typescript
import { getVirusScannerStatus } from '@/lib/virus-scan';

const status = await getVirusScannerStatus();
console.log(status);
// {
//   available: true,
//   host: 'localhost',
//   port: 3310,
//   failClosed: false,
//   disabled: false
// }
```

## Performance and Coverage

Scan time depends on file size, signatures, daemon resources, and network
latency. Measure representative deployment traffic rather than relying on
fixed latency estimates. A clean verdict or an EICAR test is not a guarantee
against all malware, hidden payloads, or unknown exploits.

## Limitations

Concurrent first requests share and await the same initialization promise.
Initialization success or failure is cached for the worker lifetime; restart
the worker after fixing an initialization failure or changing scanner settings.
Runtime scan errors still follow the configured fail-open/fail-closed policy.

The upload route logs a clean verdict only when the scanner was available.
Allowed unscanned uploads receive an explicit fail-open warning; blocked scans
are not automatically labeled as confirmed infections.

## Future Improvements

Deployment-specific scanner connectivity, signature-update monitoring, and
failure-policy verification remain operational work. They are not enabled by
merging the local validation changes.

## Troubleshooting

### "Scanner unavailable" Error

**Possible causes**: daemon not running, definitions unavailable, connection
blocked, or initialization previously failed in the application worker.

**Solution**:
```bash
# Temporary macOS validation (after configuring and updating signatures)
/opt/homebrew/opt/clamav/sbin/clamd \
  --config-file=/absolute/path/to/clamd.conf --foreground

# Linux
sudo systemctl start clamav-daemon
```

### Slow Scans

**Problem**: First scan takes 10+ seconds

**Cause**: ClamAV loading virus definitions into memory

**Solution**: Verify `PING`/`PONG` readiness before sending uploads. Concurrent
application requests wait for the same initialization rather than skipping it.

### False Positives

**Problem**: Clean files rejected as infected

**Solution**: Update ClamAV virus definitions
```bash
# macOS: use your explicitly prepared updater configuration
freshclam --config-file=/absolute/path/to/freshclam.conf --stdout
# Reload/restart your daemon, then restart a previously failed application worker.

# Linux
sudo systemctl stop clamav-daemon
sudo freshclam
sudo systemctl start clamav-daemon
```

## References

- [ClamAV Documentation](https://docs.clamav.net/)
- [Node ClamAV Library](https://github.com/kylefarris/clamscan)
- [ImageKit Content Moderation](https://docs.imagekit.io/features/content-moderation)
- [EICAR Test File](https://www.eicar.org/download-anti-malware-testfile/)

## Related Documentation

- [Security Implementation](../guides/security.md)
- [Avatar Upload Flow](./avatar-upload.md)
- [ImageKit Integration](../../IMAGEKIT_FLAT_FOLDER_IMPLEMENTATION_PLAN.md)
