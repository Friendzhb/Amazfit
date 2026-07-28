<p align="center">
  <img src="./icon.png" width="112" alt="Ring Notes icon">
</p>

<h1 align="center">Ring Notes</h1>

<p align="center">A local notes and reminders app for Amazfit watches with round Zepp OS displays. It supports Pinyin input, categories, scheduled reminders, and a reading mode.</p>

<p align="center">
  <a href="./README.md">中文文档</a> ·
  <a href="#features">Features</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#usage">Usage</a> ·
  <a href="#development-and-build">Development</a> ·
  <a href="./LICENSE">MIT License</a>
</p>

> [!NOTE]
> Current version: `v2.0.0` · App ID: `1121556` · Requires Zepp OS 3.0 or later.

## Features

### Notes

- Shows notes in reverse chronological order with a title, preview, and timestamp.
- Filters notes by All, Pinned, or Important. You can change pinned and important status from a note's detail page.
- Create, edit, and delete notes. Deletion requires confirmation.
- Organize notes by category and view the note count for each category.

### Pinyin Input

- Includes a Pinyin dictionary for Chinese input and character selection.
- Candidate characters can be paged left and right, with common characters ranked first.
- Uses a QWERTY keyboard with delete, space, line break, number and symbol mode, and Chinese or English mode.
- Lays out text against the usable chord width of a round display. Input moves to the next page after four visual lines to avoid clipping near the screen edge.

### Reminders and Alarms

- Set a one-time reminder for a date and time. The watch shows the note title and vibrates when the reminder is due.
- Select hours and minutes with vertically scrolling wheels, then adjust the date backward or forward.
- Includes quick options for 1, 5, 10, 15, and 30 minutes, plus 1, 2, and 4 hours.
- Reminders vibrate in five groups of five short pulses. Tap Acknowledge or Snooze 5 Minutes to stop the vibration.
- Registers reminders through the Zepp OS `@zos/alarm` API, so a reminder can wake the app even when it is not already open.

### Reading and Statistics

- Reading mode displays a note full screen with adjustable font size and line spacing.
- Tracks the total number of notes, category distribution, and reminders.
- A digital crown turns pages or scrolls by rotation direction. Devices with physical direction keys can use `UP` and `DOWN` for the same navigation.

## Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/home.jpg" alt="Home screen" width="100%"><br>
      <sub><b>Home</b><br>Note list, filters, and bottom navigation</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/editor.jpg" alt="Editor" width="100%"><br>
      <sub><b>Editor</b><br>Pinyin candidates, QWERTY keyboard, and paged input</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <img src="./docs/images/reminder-setup.jpg" alt="Reminder setup" width="100%"><br>
      <sub><b>Reminder setup</b><br>Time wheels, date adjustment, and quick options</sub>
    </td>
    <td width="50%" align="center">
      <img src="./docs/images/alarm.jpg" alt="Reminder alert" width="100%"><br>
      <sub><b>Reminder alert</b><br>Due notification, note title, and vibration</sub>
    </td>
  </tr>
</table>

## Supported Devices

`app.json` currently declares support for these Amazfit watches with round displays:

| Device family | Design resolution | Navigation |
| --- | ---: | --- |
| Amazfit Balance | 480 × 480 | Crown, touch, or direction keys when available |
| Amazfit T-Rex 3 | 480 × 480 | Touch or direction keys when available |
| Amazfit T-Rex 3 Pro | 480 × 480 | Touch or direction keys when available |
| Amazfit Cheetah Pro | 480 × 480 | Crown, touch, or direction keys when available |
| Amazfit GTR 4 | 466 × 466 | Crown, touch, or direction keys when available |
| Amazfit Active 2 | 466 × 466 | Crown, touch, or direction keys when available |

> [!TIP]
> Crown navigation follows Zepp OS `KEY_HOME` events with a non-zero `degree`. It responds directly to the rotation direction and does not accumulate a threshold. Pressing the crown does not turn a page. Devices without a crown fall back to `UP` and `DOWN` direction keys.

## Usage

### Create a Note

1. Open the app to reach the home page.
2. Tap New in the top-right corner to open the editor.
3. Enter text with the Pinyin keyboard, then page through the candidate area to select Chinese characters.
4. Tap Done to save the note and return to the refreshed home page.

### Set a Reminder

1. Open a note's detail page and tap Reminder.
2. Scroll the wheels to choose the hour and minute. Use Previous Day or Next Day to adjust the date.
3. Tap Set This Time, or choose one of the quick time options.
4. When the reminder is due, the watch displays an alert and vibrates. Tap Acknowledge to close it, or Snooze 5 Minutes to delay it.

### Read and Organize Notes

1. Tap a note on the home page to open its detail page. You can mark it as pinned or important, or enter reading mode.
2. Tap Categories in the bottom navigation to view category note counts.
3. Tap Search in the bottom navigation to find notes by keyword.
4. Tap Settings in the bottom navigation to clear all local data after confirmation, or open the About page.

> [!WARNING]
> Clearing all data cannot be undone. The app requires confirmation before deleting data.

## Development and Build

### Prerequisites

- Node.js, preferably a maintained LTS release
- Zepp OS development environment
- Access to an npm registry

### Install Dependencies

```bash
npm install
```

### Build the Package

```bash
npm run build
```

Build output is written to `dist/`. On Windows, you can also run:

```bat
build.cmd
```

### Start Zeus Preview

```bash
npm run preview
```

On Windows, you can also run:

```bat
preview.cmd
```

## Project Structure

```text
app.js                 # Watch app entry point, reminder wake-up handling, and alarm lifecycle
page/home.js           # Home page: note list, filters, and bottom navigation
page/editor.js         # Editor: Pinyin input, QWERTY keyboard, and paged layout
page/detail.js         # Note detail: pinned and important flags, plus reminder entry
page/reminder.js       # Reminder setup: time wheels, date adjustment, and quick options
page/alarm.js          # Reminder alert: dialog, vibration, and snooze
page/alarm-list.js     # Reminder list: view and manage scheduled reminders
page/reader.js         # Reading mode: full-screen note paging
page/category.js       # Category statistics: notes in each category
page/search.js         # Search notes by keyword
page/stats.js          # Note, category, and reminder statistics
page/settings.js       # Watch settings: clear local data and open About
page/about.js          # App information and repository QR code
utils/ui.js            # Shared crown, key, and gesture navigation helpers
utils/pinyin.js        # Pinyin dictionary
utils/storage.js       # Local storage layer
utils/constants.js     # Theme and shared constants
utils/time.js          # Time formatting
utils/display.js       # Wake-lock and display helpers
docs/images/           # README screenshots
```

## Verification

```bash
npm run build
```

The build compiles all target pages and device assets. It verifies six targets and packages the corresponding `.zpk` files for all 22 declared `deviceSource` values through `manifest.json`.

## License

This project is released under the [MIT License](./LICENSE). You may use, modify, distribute, and use it commercially as long as you retain the copyright and license notice.
