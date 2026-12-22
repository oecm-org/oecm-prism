# Publishing the image

[image.yml](../.github/workflows/image.yml) builds the image from the branches `main` of oecm-prism,
[oecm-tools](https://github.com/apostx/oecm-tools) and
[domain-map](https://github.com/apostx/domain-map), and publishes it to
`ghcr.io/apostx/oecm-prism`, for computers with an Intel or AMD processor and for those with an ARM
one. It runs

- after every change of `main` here;
- every night, when one of the three has changed since the last image;
- by hand: **Actions**, **Image**, **Run workflow**.

Before it publishes, it starts the image and runs the browser journeys on the example model. When one
fails, the image before stays the newest.

The image is private, as it contains DomainMap, whose repository is private.

## Once: the key of domain-map

A workflow can read only its own repository and public ones. For domain-map it needs a key, which can
read that repository and nothing else:

1. Make a key pair, without a passphrase:

   ```sh
   ssh-keygen -t ed25519 -N "" -C "oecm-prism image" -f prism-key
   ```

2. Add the content of `prism-key.pub` to domain-map: **Settings**, **Deploy keys**, **Add deploy
   key**. Leave **Allow write access** off.
3. Add the content of `prism-key`, with its first and last line, to oecm-prism: **Settings**,
   **Secrets and variables**, **Actions**, **New repository secret**, with the name
   `DOMAIN_MAP_KEY`.
4. Delete both files.

## Tags

- `latest` is the newest image.
- `prism-<commit>-tools-<commit>-map-<commit>` names the three commits that an image is built from.
  To go back to one, set `PRISM_IMAGE` in `.env`; the package page on GitHub lists them all.
