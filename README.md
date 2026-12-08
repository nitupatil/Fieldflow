# Aquanic WhatsApp Console

A static GitHub Pages frontend that calls the Supabase `send-whatsapp` Edge Function. The Meta token remains server-side in Supabase Edge Function secrets.

## Supabase Edge Function secrets

Set these in Supabase Dashboard → Edge Functions → Secrets:

- `WHATSAPP_ACCESS_TOKEN`: Meta System User access token (never place in this repository or browser)
- `WHATSAPP_PHONE_NUMBER_ID`: `1453366927864565`
- `WHATSAPP_GRAPH_VERSION`: `v26.0`
- `WHATSAPP_TEST_KEY`: create a long random value and enter the same value in the website's Test access key field
- `WHATSAPP_TEST_RECIPIENT`: `+919067505161` (approved test destination)

The function is configured for a no-login test but rejects requests without the test key and rejects any recipient other than the approved test number. Rotate the test key after testing. Never expose the Meta token.

## Publish

Enable GitHub Pages for this repository using **Deploy from a branch → main → /(root)**. The site will be available at the repository's GitHub Pages URL.

## Notes

A successful response means Meta accepted the message request; it does not by itself guarantee delivery. Free-form text messages outside the 24-hour customer-service window generally require an approved WhatsApp template. Use the template function for approved templates.
