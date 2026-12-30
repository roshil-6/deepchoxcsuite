import type { ComponentChildren } from 'preact';
import { BRAND, STUDIO } from '@/brand';
import { Mark } from '@/ui/Brand';
import { GAMES } from './catalogue';
import { InstallButton } from './install';

const Page = ({ title, lead, children }: { title: string; lead: string; children: ComponentChildren }) => (
  <main class="page"><h1 tabIndex={-1}>{title}</h1><p class="lead">{lead}</p>{children}</main>
);

export function About() {
  return (
    <Page title={`Made by ${STUDIO}`} lead={`${BRAND} is a small collection of 3D games built to feel right before anything else: how a tyre lets go, how a wing stalls, how a bike lands.`}>
      <section class="studio">
        <Mark size={260} />
        <div>
          <h2>Everything here is our own</h2>
          <p>The cars, planes, bikes, tracks, cities and sounds are made in code by {STUDIO}. Every film on this site was recorded from the games themselves.</p>
          <p>There are {GAMES.length} finished games. A new one appears only when it is complete, tested and worth your time.</p>
        </div>
      </section>
      <div class="facts">
        <section class="panel"><h2>Credits and rights</h2><p>Game design, code, art and sound: {STUDIO}.</p><p>© {new Date().getFullYear()} {STUDIO}. All rights reserved. The open source parts listed here keep their own licences.</p></section>
        <section class="panel"><h2>Names and trademarks</h2><p>Airbus A380, Boeing 777 and Boeing 747 are named only to say which aircraft each model is based on. {STUDIO} and {BRAND} are not connected to, or endorsed by, Airbus or Boeing. Other company names on boards and signs in the games are made up.</p></section>
        <section class="panel"><h2>Open source we use</h2>
          <ul>
            <li>Three.js, MIT licence</li><li>Rapier physics, Apache 2.0 licence</li><li>Preact, MIT licence</li>
            <li>Unbounded and Figtree typefaces, SIL Open Font Licence 1.1</li>
          </ul><a class="btn" href="/licenses.txt" target="_blank" rel="noopener">Full licence texts</a></section>
      </div>
    </Page>
  );
}

export function Help() {
  return (
    <Page title="Help" lead="Quick answers for getting a game running well.">
      <div class="facts">
        <section class="panel"><h2>Controls</h2><p>Play with a keyboard, a gamepad or your thumbs. Each game page lists its keys, and the first run teaches them as you go. Press Escape to pause.</p>
          <p>On a phone or tablet the games play sideways only. If the screen does not turn, switch off rotation lock.</p>
          <p>Driving and flying aids can be switched on or off on the game page or in the pause menu.</p></section>
        <section class="panel"><h2>It runs slowly</h2><p>In your profile, set graphics quality to Low, or leave it on Automatic so the game adjusts itself. Closing other tabs and plugging in a laptop also help.</p><a class="btn" href="/profile">Open graphics settings</a></section>
        <section class="panel"><h2>A game will not start</h2><p>The games need WebGL 2, which current versions of Chrome, Edge, Firefox and Safari have. If you see an error, update the browser and check that hardware acceleration is switched on in its settings.</p></section>
        <section class="panel"><h2>Play offline</h2><p>Open a game once while online and it keeps working without a connection. Film previews need the internet.</p>
          <p>On a phone, choose Add to Home Screen in the browser menu for a full-screen icon.</p><InstallButton /></section>
        <section class="panel"><h2>My progress is gone</h2><p>Best results, stages and settings live in this browser on this device. They do not follow you to another device, and clearing site data deletes them.</p></section>
        <section class="panel"><h2>Motion and sound</h2><p>Animation, motion blur, vibration and volume are all in your profile. If your device asks for reduced motion, the site follows it.</p><a class="btn" href="/profile">Open motion and sound</a></section>
      </div>
    </Page>
  );
}

export function Privacy() {
  return (
    <Page title="Privacy" lead="The short version: the site keeps your progress on your device and does not send it to us.">
      <div class="facts">
        <section class="panel"><h2>What is stored</h2><p>Your player name, helmet, favourites, recently played games, best results, unlocked stages and settings are saved in this browser's local storage. Game files are also kept so you can play offline.</p></section>
        <section class="panel"><h2>What is not there</h2><p>There are no accounts, adverts, analytics, tracking cookies or third-party scripts on this site.</p></section>
        <section class="panel"><h2>What the server sees</h2><p>As with any website, the company that hosts the files receives ordinary requests for them, including your IP address and browser type.</p></section>
        <section class="panel"><h2>Deleting it</h2><p>Clear the site data for this address in your browser settings. That removes your progress, settings and downloaded games, and cannot be undone.</p></section>
      </div>
    </Page>
  );
}
