import { safeExternalUrl } from './safeExternalUrl'

/** Plain text with web addresses turned into links; punctuation after an address stays text. */
export default function LinkedText({ text }: { text: string }) {
  return <>{text.split(/(https?:\/\/[^\s<>«»"]*[^\s<>«»".,;:!?)\]])/gi).map((part, index) => index % 2 && safeExternalUrl(part)
    ? <a key={index} href={part} target="_blank" rel="noopener noreferrer">{part}</a>
    : part)}</>
}
