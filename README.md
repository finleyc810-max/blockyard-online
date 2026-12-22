# Blockyard Online

Shares capes, emotes and badges between people who use Blockyard. It needs Node 20 or newer and nothing else.

    node server.js

On render.com the free plan works: `render.yaml` holds the settings. It sleeps after 15 quiet minutes and takes about a minute to wake up.
Any other host that runs Node and gives you an https address is fine too. Set `TRUST_PROXY=1` there.
Then paste that address in Blockyard under Settings > Advanced. To give it to everyone who uses your build, put it in `BuiltIn` in the `Online` class in `src/Core.cs` and rebuild.

**Friends:** Hangout sends the IDs of your friends and who you invite. Two players only see each other when both added each other, and an invite only goes to the friends it names. The server sees the invite code while the invite is on.

**What it knows:** the Minecraft ID of each player who is online, their cape and emote, and which player IDs they ask about. It is all in memory and gone after 45 seconds. Players prove who they are through Mojang, so it never receives a password or login token.

**The owner:** `badges.json` names the owner, like `{ "Notch": "owner" }`. The first login under that name fixes the account, so a name change or a stolen name does not move it. Only the owner gives ranks and makes capes and emotes, on the Admin page of the launcher. The owner's own game connects that launcher, by handing over the fingerprint of a secret that stays on the owner's PC.

**Ranks:** each has a name, a color, and either gets the VIP capes and emotes or not. The server takes VIP things off everyone else. Give ranks away for free. Mojang's guidelines do not allow selling capes or mod features.

**Where it is kept:** ranks, capes and emotes have to outlive a restart.

- On your own computer or a host with a disk, set `DATA` to a folder.
- On render.com's free plan, set `GITHUB_TOKEN` under Environment. Make it on GitHub as a fine-grained token for only this repository, with Contents set to read and write. The server keeps everything in a branch called `data`, which it makes itself. In a public repository anyone can read that list. Set `GITHUB_REPO` to `you/repository` if the host does not say which one it is.

Without either the server still runs, but it refuses to save instead of losing things later.

**Tests:** `node test.js` and `node test-github.js`.
