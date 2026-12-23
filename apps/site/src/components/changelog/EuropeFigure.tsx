export function EuropeFigure() {
  return (
    <div
      aria-hidden="true"
      className="relative mx-auto grid h-[300px] w-[440px] place-items-center overflow-hidden rounded-xl edge"
    >
      <img
        src="/changelog/eu-flag.svg"
        alt=""
        width={440}
        height={300}
        className="absolute inset-0 size-full"
      />
      <img
        src="/phone/icon.png"
        alt=""
        width={116}
        height={116}
        className="relative! size-29 rounded-[26px]"
      />
    </div>
  );
}
