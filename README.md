# Blockyard Online

Shares capes, emotes and badges between people who use Blockyard. It needs Node 20 or newer and nothing else.

    node server.js

On render.com the free plan works: `render.yaml` holds the settings. It sleeps after 15 quiet minutes and takes about a minute to wake up.
Any other host that runs Node and gives you an https address is fine too. Set `TRUST_PROXY=1` there.
Then paste that address in Blockyard under Settings > Advanced. To give it to everyone who uses your build, put it in `BuiltIn` in the `Online` class in `src/Core.cs` and rebuild.

**Friends:** Hangout sends the IDs of your friends and who you invite. Two players only see each other when both added each other, and an invite only goes to the friends it names. The server sees the invite code while the invite is on.

**What it knows:** the Minecraft ID of each player who is online, their cape and emote, and which player IDs they ask about. It is all in memory and gone after 45 seconds. Players prove who they are through Mojang, so it never receives a password or login token.

**VIP:** add players to `badges.json` next to it, like `{ "Notch": "vip", "jeb_": "vip" }`. They get a gold star, the VIP capes and the VIP emotes within a minute. The server takes VIP things off everyone else. Give VIP away for free. Mojang's guidelines do not allow selling capes or mod features.
