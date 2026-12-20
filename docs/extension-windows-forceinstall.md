# Force-install the Owntube extension on one Windows laptop

This guide installs **Owntube Activity** (the `extension/` folder) on a child's Windows laptop with Chrome's **ExtensionInstallForcelist** policy. A force-installed extension can't be removed or turned off from Chrome, and its Owntube address and token can come from policy too, so they can't be changed.

It's written for one family laptop, by the parent, who has a Windows **administrator** account on it. The child should use a **standard** (non-administrator) Windows account: anyone with administrator rights can delete these registry settings.

Nothing here hides the extension from the child: Chrome shows *Installed by your organization* on it, and the extension still shows its notice and records nothing until the child presses **I have read this**.

## Which route?

Chrome on Windows **only force-installs extensions from outside the Chrome Web Store when the computer is managed**: joined to an Active Directory domain, joined to Microsoft Entra ID (Azure AD), or with Chrome **enrolled in Chrome Enterprise Core** (Google's cloud management for Chrome). On a normal home laptop, a policy that points at your own `.crx` file is accepted in `chrome://policy`, but the extension is **not installed**. (This is in Google's description of the [ExtensionInstallForcelist](https://chromeenterprise.google/policies/#ExtensionInstallForcelist) policy.)

So pick one:

| | Route A: your own package + Chrome Enterprise Core | Route B: Chrome Web Store, unlisted |
|---|---|---|
| Where the extension comes from | A `.crx` file you make, kept in a folder on the laptop (or on your own web server) | Google's Web Store, as an *unlisted* item (only people with the link find it) |
| What you need | A Google admin account for Chrome Enterprise Core, which needs a domain you own | A Chrome Web Store developer account (one-time registration fee) and Google's review of each version |
| Updates | You pack a new version and replace two files | You upload a new version; Chrome updates by itself |
| Section | [Route A](#route-a-your-own-package-with-chrome-enterprise-core) | [Route B](#route-b-chrome-web-store-unlisted) |

Both routes end with the same registry settings and the same checks ([Check that it worked](#check-that-it-worked)).

**Tested:** the packaging helper and the update manifest were checked with Chromium on Linux (where this restriction doesn't exist): the policy `EXTENSION_ID;file:///…/updates.xml` installed the packed extension, its ID matched the helper's, and the extension read `serverUrl` and `token` from policy. The Windows-only parts (registry, enrollment) follow Google's documentation and haven't been run on a Windows machine by the author.

**Words to replace** below:

- `OWNTUBE_FOLDER`: where the Owntube project is on the laptop (the folder with `server.js`).
- `https://owntube.example.com`: the address you open Owntube with.
- `otx_…`: the child's extension token from Owntube (step A6).
- `EXTENSION_ID`: the 32-letter ID that step A4 (or the Web Store) gives you.

**Where to type commands.** *PowerShell as administrator*: press Start, type *PowerShell*, right-click **Windows PowerShell** › **Run as administrator**. Paste with a right-click.

---

## Route A: your own package, with Chrome Enterprise Core

### A1. Get the latest Owntube files

In PowerShell (it doesn't need to be the administrator one for this step):

```powershell
cd OWNTUBE_FOLDER
git pull
node --version
```

`node --version` should print `v20` or newer (Owntube already needs it).

### A2. Make the extension folder

The packaged extension lives in `C:\OwntubeExtension`. Made from an administrator PowerShell, a standard Windows account can read it but not change it.

```powershell
New-Item -ItemType Directory -Force C:\OwntubeExtension
cd OWNTUBE_FOLDER
node tools\extension-package.mjs prepare C:\OwntubeExtension
```

This copies `extension\` to `C:\OwntubeExtension\owntube-activity` and adds one line to the copy's `manifest.json`: `"update_url": "file:///C:/OwntubeExtension/updates.xml"`. Chrome uses that address later to look for new versions. The files in the project itself are not changed.

### A3. Pack it in Chrome

1. In Chrome, open `chrome://extensions` and switch on **Developer mode** (top right).
2. Press **Pack extension**.
3. **Extension root directory**: `C:\OwntubeExtension\owntube-activity`
4. **Private key file**: leave it **empty** the first time.
5. Press **Pack extension**. Chrome writes two files next to the folder:
   - `C:\OwntubeExtension\owntube-activity.crx`: the package.
   - `C:\OwntubeExtension\owntube-activity.pem`: the **private key**. It decides the extension's ID and is needed for every update. **Back it up** (for example on a USB stick or in your password manager), **never share it**, and never put it in the Git repository: whoever has it can make "updates" for this extension.
6. Switch **Developer mode** off again.

### A4. Write the update manifest and get the ID

```powershell
cd OWNTUBE_FOLDER
node tools\extension-package.mjs manifest C:\OwntubeExtension
```

It prints the **extension ID**, writes `C:\OwntubeExtension\updates.xml` and prints the registry lines for step A7. `updates.xml` looks like this (Chrome's [update manifest](https://developer.chrome.com/docs/extensions/how-to/distribute/host-on-linux) format):

```xml
<?xml version='1.0' encoding='UTF-8'?>
<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>
  <app appid='EXTENSION_ID'>
    <updatecheck codebase='file:///C:/OwntubeExtension/owntube-activity.crx' version='1.0.0' />
  </app>
</gupdate>
```

`C:\OwntubeExtension` now holds:

```
owntube-activity\        the unpacked copy (with update_url)
owntube-activity.crx     the package Chrome installs
owntube-activity.pem     the private key (keep a backup, keep it secret)
updates.xml              tells Chrome the ID, version and where the .crx is
```

> **From a web server instead of the folder.** If you'd rather host the two files (for example on your Owntube server behind HTTPS), run both commands with `--base https://your-server/owntube-ext`, pack again, and put `owntube-activity.crx` and `updates.xml` at that address. The steps below stay the same; the registry line then contains the `https://…/updates.xml` address.

### A5. Enroll Chrome in Chrome Enterprise Core

This is what lets Chrome on Windows install a package that isn't from the Web Store.

1. Sign up for **Chrome Enterprise Core** with Google ([Set up Chrome Enterprise Core](https://support.google.com/chrome/a/answer/9301420)). You need a Google admin account linked to a domain you own; the sign-up guides you through it. Check the current price on Google's page (it has been offered at no cost).
2. In the [Google Admin console](https://admin.google.com), go to **Devices › Chrome › Managed browsers** and press **Enroll** (the ➕ / enroll icon). Copy the **enrollment token**.
3. On the laptop, in PowerShell **as administrator** (replace `YOUR_ENROLLMENT_TOKEN`):

   ```powershell
   reg add "HKLM\SOFTWARE\Policies\Google\Chrome" /v CloudManagementEnrollmentToken /t REG_SZ /d "YOUR_ENROLLMENT_TOKEN" /f
   ```

4. Close Chrome completely (all windows; also check the system tray) and open it again.
5. Open `chrome://management`: it should say the browser is **managed by** your domain. In the Admin console, the laptop appears under **Managed browsers** after a few minutes.

Google's own steps are in [Enroll cloud-managed Chrome browsers](https://support.google.com/chrome/a/answer/9301891). If enrollment doesn't take, check `chrome://version`: Chrome installed **for all users** (`C:\Program Files\Google\Chrome\…`) is the setup Google documents; a Chrome installed only for one user (`…\AppData\Local\…`) may need reinstalling for all users first.

### A6. Make the child's token in Owntube

In Owntube: **👪 Family** › the child's card › **🌐 Chrome extension** › **Make a token** (or **New token**). Copy it: it is shown once. A new token stops the old one, so a copy of the extension that was loaded unpacked before stops reporting.

If the extension was loaded unpacked on this laptop before, remove that copy now (`chrome://extensions` › Owntube Activity › **Remove**): it has a different ID, and two copies would both count.

### A7. Set the policies (registry)

In PowerShell **as administrator**, paste the lines that step A4 printed, with your own address and token. They look like this:

```powershell
reg add "HKLM\SOFTWARE\Policies\Google\Chrome\ExtensionInstallForcelist" /v 1 /t REG_SZ /d "EXTENSION_ID;file:///C:/OwntubeExtension/updates.xml" /f
reg add "HKLM\SOFTWARE\Policies\Google\Chrome\3rdparty\extensions\EXTENSION_ID\policy" /v serverUrl /t REG_SZ /d "https://owntube.example.com" /f
reg add "HKLM\SOFTWARE\Policies\Google\Chrome\3rdparty\extensions\EXTENSION_ID\policy" /v token /t REG_SZ /d "otx_…" /f
```

- `ExtensionInstallForcelist` is a list: each entry is a numbered value (`1`, `2`, …) with `ID;update address`. If the list already has a `1` for something else, use the next free number.
- `serverUrl` and `token` are read by the extension from Chrome's *managed storage* (`extension/managed_schema.json`). Its Settings page then shows them read-only.

Then close Chrome completely and open it again. Continue with [Check that it worked](#check-that-it-worked).

### Updating the extension (Route A)

When a new Owntube version changes the extension (its `version` in `extension/manifest.json` goes up; **1.3.0** added the content script (1.3.3 hides by structure and with a blanket layer, see the README changelog) that hides YouTube's overlay inside Owntube's embedded videos, with the checkbox in the popup to turn it off):

```powershell
cd OWNTUBE_FOLDER
git pull
node tools\extension-package.mjs prepare C:\OwntubeExtension
```

Pack again in `chrome://extensions` (Developer mode › **Pack extension**), with root directory `C:\OwntubeExtension\owntube-activity` and this time **Private key file** `C:\OwntubeExtension\owntube-activity.pem` (the same key, so the ID stays the same). Chrome asks to overwrite the `.crx`: yes. Then:

```powershell
node tools\extension-package.mjs manifest C:\OwntubeExtension
```

Chrome looks for updates every few hours and at start-up. To update at once: restart Chrome, or in `chrome://extensions` switch on Developer mode and press **Update**. The registry lines don't change.

---

## Route B: Chrome Web Store, unlisted

1. Register as a developer in the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole) (one-time registration fee).
2. Zip the **contents** of the `extension` folder (so `manifest.json` is at the top of the zip). Don't add `update_url`: the Web Store sets it.
3. **New item** › upload the zip. Fill in the listing and the privacy section (the extension records domains, time and visit times and sends them to your own Owntube server; say so). Under **Distribution**, choose **Unlisted**. Submit for review.
4. Once published, copy the item's **ID** (in the dashboard, and in the item's web address).
5. Make the child's token (step A6), remove any unpacked copy, and set the policies in PowerShell **as administrator**:

   ```powershell
   reg add "HKLM\SOFTWARE\Policies\Google\Chrome\ExtensionInstallForcelist" /v 1 /t REG_SZ /d "EXTENSION_ID;https://clients2.google.com/service/update2/crx" /f
   reg add "HKLM\SOFTWARE\Policies\Google\Chrome\3rdparty\extensions\EXTENSION_ID\policy" /v serverUrl /t REG_SZ /d "https://owntube.example.com" /f
   reg add "HKLM\SOFTWARE\Policies\Google\Chrome\3rdparty\extensions\EXTENSION_ID\policy" /v token /t REG_SZ /d "otx_…" /f
   ```

6. Restart Chrome and continue with [Check that it worked](#check-that-it-worked).

Updates: raise `version` in the manifest, zip, upload, and wait for review; Chrome updates by itself.

---

## Check that it worked

1. **`chrome://policy`**: press **Reload policies**.
   - Under **Chrome Policies**, `ExtensionInstallForcelist` shows your entry with **Status: OK** (Source: *Platform*, Applies to: *Machine*). With Route A, `CloudManagementEnrollmentToken` is there too.
   - Further down, a section **Owntube Activity** (or the extension's ID) lists `serverUrl` and `token`, Status **OK**.
   - Tick **Show policies with no value set** only if you're looking for a policy that should be there but isn't.
2. **`chrome://extensions`**: **Owntube Activity** is listed with *Installed by your organization* (a building icon). There's no **Remove** button and the on/off switch can't be turned off. The version is the one you packed.
3. **The extension itself**: Chrome opens its notice page. Let the child read it and press **I have read this**. Its Settings page (from the toolbar popup) shows the address and token greyed out with *These are set by your Chrome policy and can’t be changed here*; **Save and test** says *Connected for* the child's name.
4. **In Owntube**: on the Dashboard, the child's **🌐 Websites** says *✓ reporting* within about 5 minutes.

## If it doesn't work

| What you see | What it means | What to do |
|---|---|---|
| The policy is in `chrome://policy` with Status OK, but the extension isn't installed | Chrome isn't managed, so it refuses a package from outside the Web Store | Route A: finish step A5 and check `chrome://management`. Or use Route B. |
| The policy is missing from `chrome://policy` | The registry value isn't where Chrome looks | Check the key path letter by letter (`HKLM\SOFTWARE\Policies\Google\Chrome\…`), that you used an administrator PowerShell, and press **Reload policies**. |
| `ExtensionInstallForcelist` shows an error or warning | Usually a typo in `ID;address` | The ID is 32 letters a–p; the address must start with `file:///` or `https://`. |
| Installed, but an old version | Chrome hasn't checked for updates yet, or `updates.xml` still has the old version | Run `manifest` again after packing; restart Chrome. The version in `updates.xml` must match `manifest.json` (1.3.3 for the YouTube overlay). |
| "Package is invalid" or the ID changed | The package was made with a different key | Pack again with the same `owntube-activity.pem`. If the key is lost, you need a new ID: pack without a key, run `manifest`, and change the registry lines to the new ID. |
| Settings page lets you type the address | The `3rdparty` policy isn't read | Check that the ID in `…\3rdparty\extensions\EXTENSION_ID\policy` is exactly the installed extension's ID, then **Reload policies**. |
| Dashboard says *hasn't read the notice yet* | The child didn't press **I have read this** | Nothing is recorded until then; the notice reopens at every Chrome start. |

## Also worth setting

All under `HKLM\SOFTWARE\Policies\Google\Chrome` (PowerShell as administrator). They close the easy ways around the extension; each also applies to you on this laptop.

```powershell
reg add "HKLM\SOFTWARE\Policies\Google\Chrome" /v IncognitoModeAvailability /t REG_DWORD /d 1 /f
reg add "HKLM\SOFTWARE\Policies\Google\Chrome" /v BrowserGuestModeEnabled /t REG_DWORD /d 0 /f
reg add "HKLM\SOFTWARE\Policies\Google\Chrome" /v BrowserAddPersonEnabled /t REG_DWORD /d 0 /f
reg add "HKLM\SOFTWARE\Policies\Google\Chrome" /v DeveloperToolsAvailability /t REG_DWORD /d 2 /f
```

- `IncognitoModeAvailability` = 1: no Incognito windows (the extension doesn't count them).
- `BrowserGuestModeEnabled` = 0 and `BrowserAddPersonEnabled` = 0: no guest window or new Chrome profile without the extension.
- `DeveloperToolsAvailability` = 2: no developer tools (they could stop the extension's worker). Skip it if you use developer tools on this laptop.

The policies only cover Chrome. Other browsers (Microsoft Edge is always installed) can be blocked for the child's Windows account with Windows' own family settings.

## Removing it

Delete the values you added (PowerShell as administrator), then restart Chrome; Chrome uninstalls the extension by itself:

```powershell
reg delete "HKLM\SOFTWARE\Policies\Google\Chrome\ExtensionInstallForcelist" /v 1 /f
reg delete "HKLM\SOFTWARE\Policies\Google\Chrome\3rdparty\extensions\EXTENSION_ID" /f
```

To leave Chrome Enterprise Core too: delete `CloudManagementEnrollmentToken` the same way and remove the browser in the Admin console (**Devices › Chrome › Managed browsers**).
