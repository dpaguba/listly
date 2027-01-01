# Listly on Windows

Download, first start and daily use are in [README.md](../README.md). This page has what is special about Windows.

**Listly is new on Windows.** Its tests run there automatically, but they do not cover the real sites or signing in. If something does not work, please [report it](https://github.com/dpaguba/listly/issues/new/choose).

## What you need

- Windows on an Intel or AMD processor. There is no separate version for ARM.
- [Google Chrome](https://www.google.com/chrome/).

## The warnings at the first start

Listly is not signed, so Windows does not know who made it.

- **"Windows protected your PC"** comes from Microsoft Defender SmartScreen. Click **More info**, then **Run anyway**. Microsoft describes this warning for unsigned programs in [SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation). It comes again with each new version.
- **A security warning about an unknown publisher** can appear instead. Choose **Run** if you downloaded the file from the [release page](https://github.com/dpaguba/listly/releases/latest).
- **No "Run anyway"**: on a computer managed by a company, the administrator can forbid it. Ask them.
- **Smart App Control blocked the program**: this protection of Windows 11 blocks unsigned programs, and Microsoft offers [no exception for a single one](https://support.microsoft.com/en-us/windows/smart-app-control-frequently-asked-questions-285ea03d-fa88-4d56-882e-6698afdb7003). You find it in the **Windows Security** app under **App & browser control**. Switching it off lowers the protection against every program, so we do not recommend it just for Listly.

If your antivirus reports Listly, do not switch the antivirus off. [Compare your download](../README.md#check-the-download) and open an issue with the exact message.

## When something does not work

| What you see | What to do |
|---|---|
| The window closes right away or says that a file is missing | You may have started Listly from inside the zip. Right-click the zip, choose **Extract All** and start it from the new folder |
| It still closes right away | Press the Windows key, type `cmd`, press Enter. Drag **Start Listly.cmd** into that window and press Enter. Now the message stays readable |
| Files are locked, or the start fails now and then | Move the program folder out of OneDrive, for example to `C:\Users\<your name>\Listly` |
| `Close the Listly Chrome window and try again`, but none is open | Restart the computer. Or open Task Manager and end a leftover Chrome that belongs to Listly |
| You are signed out after every restart | Press **Done, save the session** in Listly after signing in. If it still happens, report it |
| `Another Listly is running` | Close the text window of the other Listly, for example of the old version after an update |
| `Port 4310 is already in use` | Look for another Listly window and close it, or restart the computer |

To stop Listly, press `Ctrl+C` in its window and type `Y` if Windows asks `Terminate batch job (Y/N)?`. Wait until Listly has ended. Closing the window at once can interrupt what it is saving.

Your data is in `%LOCALAPPDATA%\Listly`. Press `Windows+R` and paste that to open it.

## For developers

Use Command Prompt. PowerShell can refuse `npm` with `running scripts is disabled on this system`. Clone into a folder outside OneDrive, and never copy `node_modules/` or `browser-profiles/` from another computer.

```
git clone https://github.com/dpaguba/listly.git
cd listly
npm ci
npm run typecheck
npm test
npm start
```

The Ctrl+C test in `stop.test.ts` is skipped on Windows, which cannot send that signal to another process.

### Check by hand

Automatic tests do not reach these places. Use an invented product. None of the steps puts an ad online, but steps 2 and 4 use your real account and [its risk](../README.md#the-rules-of-the-platforms).

| # | Do | Expected |
|---|---|---|
| 1 | Create a product with a JPG and an iPhone HEIC photo, press **Open photo folder** twice | Explorer shows both photos, and the second time gives no error |
| 2 | In **Settings**, sign in, press **Done, save the session**, restart Listly | You are still signed in |
| 3 | Check that **Stop before submitting** is on | It is on |
| 4 | Give the product a text and a category, press **Publish**, compare the form, close the tab **without submitting** | The product shows "check by hand". Answer **It is not online** |
| 5 | Press `Ctrl+C`, answer `Y` | Listly's Chrome closes, and Listly starts again right away |

Do not try out deletion on the **Ads** page. Those are your real ads.

### Where to look

These are guesses about where Windows can differ, and not known bugs.

| Symptom | Look at |
|---|---|
| Chrome does not start, or its profile counts as in use | `launch` and `isProfileInUse` in `server/src/browser/context.ts`. The check reads Chrome's error text |
| The sign-in is lost after a restart | the Chrome arguments in the same file |
| `Ctrl+C` leaves Chrome or Node running | `server/src/stop-signal.ts`, `server/src/run-server.ts` |
| `EBUSY` or `EPERM` with the photo folder | `server/src/photo-folder.ts` |
| HEIC photos fail | `server/src/photos.ts` |
| Prompt tests fail on every line | line endings: `git ls-files --eol server/test/fixtures` must show `w/lf` |

`browser-profiles/debug/` holds a screenshot and the page after a failed publish. They show your account, so never attach them to an issue.
