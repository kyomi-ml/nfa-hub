# Code signing

## NFA Hub Local Build certificate

Since 2.3.1 the NFA Hub release exe files and MSI are Authenticode-signed with the project-local certificate:

- Subject: `CN=NFA Hub Local Build`
- Thumbprint (SHA-1): `3B8B77FC854CB18A8AA20F20E0918A4A63CE1516`
- Valid until: 2029-12-25
- Public certificate: [`installer/NFA-Hub-Local-Build.cer`](../installer/NFA-Hub-Local-Build.cer)

It is a self-signed certificate, not a CA-issued one. Windows will report the publisher as unknown until the public certificate is trusted. The release `SHA256SUMS.txt` remains the authoritative integrity check and is verified by the built-in updater.

### Trust it on your PC (current user, no admin)

```powershell
certutil -user -addstore Root installer\NFA-Hub-Local-Build.cer
certutil -user -addstore TrustedPublisher installer\NFA-Hub-Local-Build.cer
Get-AuthenticodeSignature .\NFA-Hub-2.3.1.msi | Format-List Status, SignerCertificate
```

`Status` should become `Valid`. You can remove it later with `certutil -user -delstore Root 3B8B77FC854CB18A8AA20F20E0918A4A63CE1516`.

## Official CA-issued certificate / CI

The Release workflow signs the exe helpers first, builds the MSI from those signed files, then signs the MSI. A payload integrity check (`scripts/check-portable.mjs`) and a live smoke test of the signed portable EXE run before packaging. Set the following repository Actions secrets:

- `WINDOWS_CERT_PFX_BASE64` — base64-encoded PFX/P12 with the code-signing EKU and private key;
- `WINDOWS_CERT_PASSWORD` — PFX password.

If you have a publicly trusted certificate (OV/EV), replace the local-build PFX in the secrets and republish a tag. No workflow changes are needed.
