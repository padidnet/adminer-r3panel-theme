export function Avatar(props: { name: string }) {
  const initial = () => (props.name.trim().slice(0, 1) || "?").toUpperCase();
  return (
    <span class="user-avatar" aria-hidden="true">
      {initial()}
    </span>
  );
}
