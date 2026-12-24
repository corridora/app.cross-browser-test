<script lang="ts">
  import FormField from '@corridora/design-system/components/FormField.svelte';
  import TextField from '@corridora/design-system/components/TextField.svelte';
  import CheckboxField from '@corridora/design-system/components/CheckboxField.svelte';
  import ButtonGroup from '@corridora/design-system/components/ButtonGroup.svelte';
  import { CBT_BULK_POLICY_MESSAGE } from '../shared/telescope-bulk.ts';
  let {
    value = $bindable(''),
    enabled = $bindable(false),
    authEnabled = $bindable(false),
    username = $bindable(''),
    password = $bindable(''),
    authOrigin = $bindable(''),
    disabled = false,
    primaryUrl = '',
  }: {
    value?: string;
    enabled?: boolean;
    authEnabled?: boolean;
    username?: string;
    password?: string;
    authOrigin?: string;
    disabled?: boolean;
    primaryUrl?: string;
  } = $props();
  const id = $props.id();
  function removeDuplicates() {
    const canonical = (url: string) => {
      try {
        return new URL(url).href;
      } catch {
        return url;
      }
    };
    const seen = new Set([canonical(primaryUrl.trim())]);
    value = value
      .split(/\r\n?|\n/)
      .map((url) => url.trim())
      .filter((url) => {
        if (!url || seen.has(canonical(url))) return false;
        seen.add(canonical(url));
        return true;
      })
      .join('\n');
  }
</script>
<CheckboxField label="Use bulk queue" bind:checked={enabled} {disabled}/>
<p>{CBT_BULK_POLICY_MESSAGE}</p>
<FormField hintDisplay="tooltip" {id} label="Additional URLs for bulk testing" hint="One HTTP(S) URL per line, in addition to the starting URL above. Up to 100 URLs use the same settings. Duplicates create separate charged tests.">
  <textarea {id} bind:value disabled={disabled||!enabled} rows="6" maxlength="204800" aria-describedby={`${id}-hint`}></textarea>
</FormField>
<ButtonGroup label="Bulk URL cleanup" align="start"><button type="button" disabled={disabled||!enabled||!value.trim()} onclick={removeDuplicates}>Remove duplicate URLs</button></ButtonGroup>
<CheckboxField label="Use shared HTTP authentication" bind:checked={authEnabled} disabled={disabled||!enabled}/>
{#if enabled&&authEnabled}
  <p>Credentials apply only to the authentication origin and stay in private execution settings. This is HTTP authentication; endpoint login flows and scripting are unavailable in bulk.</p>
  <TextField label="Bulk HTTP username" bind:value={username} {disabled} maxlength={512} autocomplete="off"/>
  <TextField label="Bulk HTTP password" bind:value={password} {disabled} maxlength={2048} type="password" autocomplete="off" revealable/>
  <TextField label="Bulk HTTP authentication origin" bind:value={authOrigin} {disabled} placeholder="https://example.com" hint="Required for a mixed-origin list. An origin includes the scheme, host and optional port."/>
{/if}
<style>p{color:var(--muted);line-height:var(--line-height-lead);}textarea{width:100%;min-width:0;box-sizing:border-box;}</style>
