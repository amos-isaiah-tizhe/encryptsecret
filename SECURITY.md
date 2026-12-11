# Security Policy

## Reporting a vulnerability
Please **do not open a public issue**. Use GitHub's private reporting
(**Security → Report a vulnerability** on this repository) or email amos-isaiah-tizhe@gmail.com
with steps to reproduce. You'll get an acknowledgement within 72 hours.

## Scope
In scope: the cryptography (`web/assets/js/crypto.js`), the API (`server/`), the CSP/headers,
the web pages, and the Windows/Android packaging. Out of scope: attacks needing a compromised
device/browser, social engineering, and volumetric DoS.

## Supported versions
Only the latest release receives security fixes.

## What we promise
Fixes are released as a new version with a CHANGELOG entry; reporters are credited unless they prefer not to be.
See [THREAT_MODEL.md](THREAT_MODEL.md) for known limitations.
