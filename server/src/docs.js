export const API_DOCS = `# OpenHolyBible developer API

Use this API to connect payment or donation systems, sync members from another system, and more.
Create keys in **Admin › API & webhooks**. Each key only has the permissions you tick.

Send the key as a header on every request:

    Authorization: Bearer ohb_xxxxxxxx

## Endpoints

| Method | Path | Permission | What it does |
|---|---|---|---|
| GET | /api/v1 | any | API info |
| GET | /api/v1/users?username=&email= | users:read | List users, or find one |
| PUT | /api/v1/users/:id | users:write | \`{"status":"active"|"disabled"}\` |
| GET | /api/v1/groups | groups:assign | List groups |
| POST | /api/v1/users/:id/groups | groups:assign | Add to group: \`{"groupId":3}\` or \`{"group":"Supporter"}\` |
| DELETE | /api/v1/users/:id/groups/:groupId | groups:assign | Remove from group |
| POST | /api/v1/invites | invites:create | \`{"days":7,"once":true}\` → \`{"code","path"}\` |
| GET | /api/v1/users/:id/progress | progress:read | Reading place and bookmarks |
| GET | /api/v1/users/:id/limits | limits:read | Effective limits, features and today's usage |

## Webhooks

Webhooks send a POST with a JSON body: \`{"event","at","data"}\`.

Events: \`user.created\`, \`user.approved\`, \`user.limit_reached\`, \`group.changed\`, \`upload.checked\`, \`invite.used\`.

Every delivery is signed. Check it like this:

    signature = "sha256=" + HMAC_SHA256(secret, timestamp + "." + rawBody)

using the \`X-OpenHolyBible-Timestamp\` and \`X-OpenHolyBible-Signature\` headers.
Reject requests whose timestamp is more than 5 minutes old.
Failed deliveries are retried with growing delays, up to 6 times.
`;
