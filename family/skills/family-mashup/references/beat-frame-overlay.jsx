const Component = ({ item }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const props = item.props || {};
  const bpm = props.bpm;
  const beatOffsetSeconds = props.beatOffsetSeconds;
  const accentColor = props.accentColor;
  const secondaryColor = props.secondaryColor;
  const showBars = props.showBars;
  const countdownAtSeconds = props.countdownAtSeconds;
  const fontFamily = props.fontFamily;

  const beatSeconds = 60 / bpm;
  const seconds = frame / fps - beatOffsetSeconds;
  const beatPosition = Math.max(0, seconds / beatSeconds);
  const beatIndex = Math.floor(beatPosition);
  const phase = beatPosition - beatIndex;
  const pulse = seconds < 0 ? 0 : Math.exp(-phase * 5);

  const rootStyle = {
    position: "absolute",
    inset: 0,
    backgroundColor: "transparent",
    overflow: "hidden",
  };

  const frameOpacity = 0.35 + 0.65 * pulse;
  const glow = 10 + 26 * pulse;
  const frameStyle = {
    position: "absolute",
    left: "3%",
    right: "3%",
    top: "1.8%",
    bottom: "1.8%",
    border: "4px solid " + accentColor,
    borderRadius: 6,
    opacity: frameOpacity,
    boxShadow: "0 0 " + glow + "px " + accentColor + ", inset 0 0 " + glow + "px " + accentColor,
  };

  const cornerLength = 96;
  const cornerBase = { position: "absolute", width: cornerLength, height: cornerLength, borderColor: "#ffffff", borderStyle: "solid", borderWidth: 0 };
  const corners = [
    { ...cornerBase, left: "3%", top: "1.8%", borderLeftWidth: 7, borderTopWidth: 7 },
    { ...cornerBase, right: "3%", top: "1.8%", borderRightWidth: 7, borderTopWidth: 7 },
    { ...cornerBase, left: "3%", bottom: "1.8%", borderLeftWidth: 7, borderBottomWidth: 7 },
    { ...cornerBase, right: "3%", bottom: "1.8%", borderRightWidth: 7, borderBottomWidth: 7 },
  ];
  const cornerNodes = corners.map((style, index) => <div key={"corner-" + index} style={style} />);

  const barCount = 24;
  const barNodes = [];
  for (let k = 0; k < barCount; k += 1) {
    const level = 0.25 + 0.75 * random("bar-" + beatIndex + "-" + k);
    const lowBias = 1 - 0.45 * (k / (barCount - 1));
    const barHeight = 14 + 210 * level * lowBias * (0.3 + 0.7 * pulse);
    const mix = k / (barCount - 1);
    const barColor = interpolateColors(mix, [0, 1], [accentColor, secondaryColor]);
    const barStyle = {
      flex: 1,
      height: barHeight,
      backgroundColor: barColor,
      borderRadius: 3,
      boxShadow: "0 0 14px " + barColor,
    };
    barNodes.push(<div key={"bar-" + k} style={barStyle} />);
  }
  const barsStyle = {
    position: "absolute",
    left: "8%",
    right: "8%",
    bottom: "5%",
    height: 240,
    display: showBars ? "flex" : "none",
    alignItems: "flex-end",
    gap: 12,
    opacity: 0.9,
  };

  const countdownElapsed = frame / fps - countdownAtSeconds;
  const countdownStep = Math.floor(countdownElapsed / beatSeconds);
  const countdownActive = countdownAtSeconds >= 0 && countdownElapsed >= 0 && countdownStep < 3;
  const countdownPhase = countdownActive ? countdownElapsed / beatSeconds - countdownStep : 0;
  const countdownDigit = countdownActive ? String(3 - countdownStep) : "";
  const countdownScale = interpolate(countdownPhase, [0, 0.5, 1], [1.3, 1, 0.94], { extrapolateRight: "clamp" });
  const countdownOpacity = interpolate(countdownPhase, [0, 0.55, 1], [1, 1, 0], { extrapolateRight: "clamp" });
  const countdownStyle = {
    position: "absolute",
    left: 0,
    right: 0,
    top: "9%",
    textAlign: "center",
    fontFamily: fontFamily,
    fontSize: 420,
    lineHeight: 1,
    color: "#ffffff",
    opacity: countdownActive ? countdownOpacity : 0,
    transform: "scale(" + countdownScale + ")",
    textShadow: "0 0 40px " + secondaryColor + ", 0 0 90px " + secondaryColor,
  };

  return (
    <div style={rootStyle}>
      <div style={frameStyle} />
      {cornerNodes}
      <div style={barsStyle}>{barNodes}</div>
      <div style={countdownStyle}>{countdownDigit}</div>
    </div>
  );
};
