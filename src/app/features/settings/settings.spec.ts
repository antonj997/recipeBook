import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsComponent } from './settings';
import { CloudCookbookService } from '../../core/services/cloud-cookbook.service';
import { AppUpdateService } from '../../core/services/app-update.service';
import { TimerPushService } from '../../core/services/timer-push.service';
import { StorageDurabilityService } from '../../core/services/storage-durability.service';
import { RecipeService } from '../../core/services/recipe.service';
import { language, setLanguagePreference } from '../../core/i18n/i18n';
import { setUnitSystem, unitSystem } from '../../core/units/unit-system';
import { SharingService } from '../../core/services/sharing.service';

describe('settings page', () => {
  const user = signal<{ email: string } | null>(null);
  const sync = vi.fn();
  const username = signal<string | null | undefined>(null);
  const setUsername = vi.fn(async (name: string | null) => {
    username.set(name);
    return 'saved' as const;
  });
  beforeEach(() => {
    user.set(null);
    username.set(null);
    setUsername.mockClear();
    const auth = {
      configured: signal(true),
      user,
      passwordRecovery: signal(false),
      callbackNotice: signal(''),
      busy: signal(false),
      accountVersion: signal(0),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: RecipeService, useValue: {} },
        {
          provide: SharingService,
          useValue: {
            username,
            loadProfile: vi.fn(async () => undefined),
            isUsernameAvailable: vi.fn(async () => true),
            setUsername,
          },
        },
        {
          provide: CloudCookbookService,
          useValue: {
            auth,
            online: signal(true),
            syncing: signal(false),
            error: signal(''),
            pending: signal(0),
            lastSynced: signal(1),
            sync,
          },
        },
        {
          provide: AppUpdateService,
          useValue: {
            available: signal(false),
            installed: signal(false),
            installable: signal(false),
            offlineReady: signal(true),
          },
        },
        {
          provide: TimerPushService,
          useValue: {
            enabled: signal(false),
            busy: signal(false),
            status: signal('off'),
            message: signal('Sign in to enable background timer alerts.'),
            canEnable: signal(false),
          },
        },
        {
          provide: StorageDurabilityService,
          useValue: {
            status: signal('persisted'),
            browserTab: signal(false),
            lastBackupAt: signal(null),
          },
        },
      ],
    });
  });
  afterEach(() => {
    setLanguagePreference('auto');
    setUnitSystem('metric');
    TestBed.resetTestingModule();
  });

  function render() {
    const view = TestBed.createComponent(SettingsComponent);
    view.detectChanges();
    return { view, root: view.nativeElement as HTMLElement };
  }
  const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim();

  it('groups everything into labelled cards of rows, without a section menu', () => {
    const { root } = render();
    expect(root.querySelector('.settings-nav')).toBeNull();
    expect([...root.querySelectorAll('.group-label')].map(text)).toEqual([
      'Account',
      'Backups',
      'App',
    ]);
    const backups = root.querySelector('#import-cookbook .settings-card')!;
    const rows = [...backups.querySelectorAll('.settings-row')];
    expect(rows.map((row) => text(row.querySelector('.row-title')))).toEqual([
      'Download a backup',
      'Restore from a backup',
    ]);
    expect(rows.map((row) => text(row.querySelector('button')))).toEqual([
      'Download',
      'Choose file',
    ]);
    const app = root.querySelector('#app-settings .settings-card')!;
    expect(app.querySelector('app-timer-alert-preferences')).not.toBeNull();
    expect(app.querySelector('app-slow-motion-switch')).not.toBeNull();
  });

  it('opens with an account card that fits a narrow screen', () => {
    user.set({ email: 'anton.jonsson99@gmail.com' });
    const { root } = render();
    const card = root.querySelector('#account .account-card')!;
    expect(text(card.querySelector('.account-avatar'))).toBe('A');
    const email = card.querySelector<HTMLElement>('.account-email')!;
    expect(text(email)).toBe('anton.jonsson99@gmail.com');
    expect(email.title).toBe('anton.jonsson99@gmail.com');
    expect(text(card.querySelector('[role=status]'))).toBe('Synced');
    // The head row holds only who and what; actions are full-width rows below it.
    expect(card.querySelector('.account-head button')).toBeNull();
    const actions = [...card.querySelectorAll<HTMLButtonElement>('.row-button')];
    expect(actions.map(text)).toEqual(['Sync now', 'Reset password', 'Sign out']);
    actions[0].click();
    expect(sync).toHaveBeenCalled();
  });

  it('offers metric, imperial and as written measures, metric first', () => {
    const { view, root } = render();
    const row = root.querySelector('#units-label')!.closest('.settings-row')!;
    expect([...root.querySelectorAll('#units-menu [role=option]')].map(text)).toEqual([
      'Metric',
      'Imperial',
      'As written',
    ]);
    expect(unitSystem()).toBe('metric');
    expect(text(row.querySelector('.row-note'))).toBe('dl, g and °C in every recipe');
    view.componentInstance.setUnits('imperial');
    view.detectChanges();
    expect(unitSystem()).toBe('imperial');
    expect(text(row.querySelector('.row-note'))).toBe('Cups, oz and °F in every recipe');
  });

  it('offers a language row that switches the whole page', () => {
    const { view, root } = render();
    const row = root.querySelector('#language-label')!.closest('.settings-row')!;
    expect(text(row.querySelector('.row-title'))).toBe('Language');
    expect(text(row.querySelector('.row-note'))).toBe('Follows this device');
    const options = [...root.querySelectorAll('#language-menu [role=option]')].map(text);
    expect(options).toEqual(['Automatic', 'English', 'Svenska']);
    view.componentInstance.setLanguage('sv');
    view.detectChanges();
    expect(language()).toBe('sv');
    expect(text(root.querySelector('h1'))).toBe('Inställningar');
    expect(text(row.querySelector('.row-title'))).toBe('Språk');
    expect(text(row.querySelector('.row-note'))).toBe('Valt för den här enheten');
    expect([...root.querySelectorAll('.group-label')].map(text)).toEqual([
      'Konto',
      'Säkerhetskopior',
      'Appen',
    ]);
  });

  it('shows the public username in the account card and changes it there', async () => {
    user.set({ email: 'anna@example.com' });
    const { view, root } = render();
    const row = () => root.querySelector('#account .username-row')!;
    expect(text(row().querySelector('.row-title'))).toBe('Username');
    expect(text(row().querySelector('.row-note'))).toBe('None');
    username.set('anna');
    view.detectChanges();
    expect(text(row().querySelector('.row-note'))).toBe('@anna');
    row().querySelector<HTMLButtonElement>('.row-action')!.click();
    view.detectChanges();
    const input = row().querySelector<HTMLInputElement>('app-username-field input')!;
    expect(input.value).toBe('anna');
    input.value = '@Anna.B';
    input.dispatchEvent(new Event('input'));
    view.detectChanges();
    [...row().querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => text(b) === 'Save')!
      .click();
    await view.whenStable();
    expect(setUsername).toHaveBeenCalledWith('anna.b');
  });

  it('has no username row when signed out', () => {
    const { root } = render();
    expect(root.querySelector('.username-row')).toBeNull();
  });
});
