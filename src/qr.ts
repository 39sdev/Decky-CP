export type QrMatrix = boolean[][];

export const QR_QUIET_ZONE = 2;

const VERSION = 4;
const SIZE = VERSION * 4 + 17;
const DATA_CODEWORDS = 64;
const BLOCK_COUNT = 2;
const DATA_CODEWORDS_PER_BLOCK = DATA_CODEWORDS / BLOCK_COUNT;
const ECC_CODEWORDS_PER_BLOCK = 18;
const MAX_BYTE_LENGTH = 62;
const FORMAT_GENERATOR = 0x537;
const FORMAT_MASK = 0x5412;
const FORMAT_ERROR_CORRECTION_BITS = 0b00; // Medium

type QrWorkMatrix = {
  modules: QrMatrix;
  reserved: QrMatrix;
};

const GF_EXP: number[] = [];
const GF_LOG: number[] = [];

for (let value = 1, exponent = 0; exponent < 255; exponent++) {
  GF_EXP[exponent] = value;
  GF_LOG[value] = exponent;
  value <<= 1;
  if ((value & 0x100) !== 0) {
    value ^= 0x11d;
  }
}

for (let index = 255; index < 512; index++) {
  GF_EXP[index] = GF_EXP[index - 255];
}

const createMatrix = (fill: boolean): QrMatrix =>
  Array.from({ length: SIZE }, () => Array(SIZE).fill(fill));

const isInBounds = (row: number, col: number): boolean =>
  row >= 0 && row < SIZE && col >= 0 && col < SIZE;

const setReservedModule = (
  work: QrWorkMatrix,
  row: number,
  col: number,
  dark: boolean
): void => {
  if (!isInBounds(row, col)) {
    return;
  }

  work.modules[row][col] = dark;
  work.reserved[row][col] = true;
};

const drawFinder = (work: QrWorkMatrix, top: number, left: number): void => {
  for (let row = -1; row <= 7; row++) {
    for (let col = -1; col <= 7; col++) {
      const matrixRow = top + row;
      const matrixCol = left + col;

      if (!isInBounds(matrixRow, matrixCol)) {
        continue;
      }

      const inPattern = row >= 0 && row <= 6 && col >= 0 && col <= 6;
      const onOuterRing =
        row === 0 || row === 6 || col === 0 || col === 6;
      const inCenter = row >= 2 && row <= 4 && col >= 2 && col <= 4;
      setReservedModule(work, matrixRow, matrixCol, inPattern && (onOuterRing || inCenter));
    }
  }
};

const drawAlignment = (work: QrWorkMatrix, centerRow: number, centerCol: number): void => {
  for (let row = -2; row <= 2; row++) {
    for (let col = -2; col <= 2; col++) {
      const distance = Math.max(Math.abs(row), Math.abs(col));
      setReservedModule(
        work,
        centerRow + row,
        centerCol + col,
        distance === 2 || distance === 0
      );
    }
  }
};

const drawTiming = (work: QrWorkMatrix): void => {
  for (let index = 8; index < SIZE - 8; index++) {
    const dark = index % 2 === 0;
    setReservedModule(work, 6, index, dark);
    setReservedModule(work, index, 6, dark);
  }
};

const reserveFormatAreas = (work: QrWorkMatrix): void => {
  for (let index = 0; index <= 5; index++) {
    setReservedModule(work, index, 8, false);
    setReservedModule(work, 8, index, false);
  }

  setReservedModule(work, 7, 8, false);
  setReservedModule(work, 8, 8, false);
  setReservedModule(work, 8, 7, false);

  for (let index = 0; index < 8; index++) {
    setReservedModule(work, 8, SIZE - 1 - index, false);
  }

  for (let index = 8; index < 15; index++) {
    setReservedModule(work, SIZE - 15 + index, 8, false);
  }
};

const createBaseMatrix = (): QrWorkMatrix => {
  const work = {
    modules: createMatrix(false),
    reserved: createMatrix(false),
  };

  drawFinder(work, 0, 0);
  drawFinder(work, 0, SIZE - 7);
  drawFinder(work, SIZE - 7, 0);
  drawTiming(work);
  drawAlignment(work, 26, 26);
  reserveFormatAreas(work);
  setReservedModule(work, VERSION * 4 + 9, 8, true);

  return work;
};

const appendBits = (bits: number[], value: number, length: number): void => {
  for (let bit = length - 1; bit >= 0; bit--) {
    bits.push((value >>> bit) & 1);
  }
};

const encodeDataCodewords = (text: string): number[] => {
  const bytes = Array.from(new TextEncoder().encode(text));

  if (bytes.length > MAX_BYTE_LENGTH) {
    throw new Error(`QR payload is too long (${bytes.length} bytes, max ${MAX_BYTE_LENGTH})`);
  }

  const bits: number[] = [];
  appendBits(bits, 0b0100, 4);
  appendBits(bits, bytes.length, 8);

  for (const byte of bytes) {
    appendBits(bits, byte, 8);
  }

  const totalDataBits = DATA_CODEWORDS * 8;
  const terminatorLength = Math.min(4, totalDataBits - bits.length);
  appendBits(bits, 0, terminatorLength);

  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const codewords: number[] = [];
  for (let index = 0; index < bits.length; index += 8) {
    let codeword = 0;
    for (let bit = 0; bit < 8; bit++) {
      codeword = (codeword << 1) | bits[index + bit];
    }
    codewords.push(codeword);
  }

  for (let padIndex = 0; codewords.length < DATA_CODEWORDS; padIndex++) {
    codewords.push(padIndex % 2 === 0 ? 0xec : 0x11);
  }

  return codewords;
};

const gfMultiply = (left: number, right: number): number => {
  if (left === 0 || right === 0) {
    return 0;
  }

  return GF_EXP[GF_LOG[left] + GF_LOG[right]];
};

const multiplyPolynomials = (left: number[], right: number[]): number[] => {
  const result = Array(left.length + right.length - 1).fill(0);

  for (let leftIndex = 0; leftIndex < left.length; leftIndex++) {
    for (let rightIndex = 0; rightIndex < right.length; rightIndex++) {
      result[leftIndex + rightIndex] ^= gfMultiply(left[leftIndex], right[rightIndex]);
    }
  }

  return result;
};

const createGeneratorPolynomial = (degree: number): number[] => {
  let generator = [1];

  for (let index = 0; index < degree; index++) {
    generator = multiplyPolynomials(generator, [1, GF_EXP[index]]);
  }

  return generator;
};

const createErrorCorrection = (data: number[], degree: number): number[] => {
  const generator = createGeneratorPolynomial(degree);
  const message = data.concat(Array(degree).fill(0));

  for (let index = 0; index < data.length; index++) {
    const factor = message[index];

    if (factor === 0) {
      continue;
    }

    for (let generatorIndex = 0; generatorIndex < generator.length; generatorIndex++) {
      message[index + generatorIndex] ^= gfMultiply(generator[generatorIndex], factor);
    }
  }

  return message.slice(data.length);
};

const createFinalCodewords = (text: string): number[] => {
  const data = encodeDataCodewords(text);
  const dataBlocks: number[][] = [];

  for (let block = 0; block < BLOCK_COUNT; block++) {
    const start = block * DATA_CODEWORDS_PER_BLOCK;
    dataBlocks.push(data.slice(start, start + DATA_CODEWORDS_PER_BLOCK));
  }

  const errorCorrectionBlocks = dataBlocks.map((block) =>
    createErrorCorrection(block, ECC_CODEWORDS_PER_BLOCK)
  );
  const finalCodewords: number[] = [];

  for (let index = 0; index < DATA_CODEWORDS_PER_BLOCK; index++) {
    for (const block of dataBlocks) {
      finalCodewords.push(block[index]);
    }
  }

  for (let index = 0; index < ECC_CODEWORDS_PER_BLOCK; index++) {
    for (const block of errorCorrectionBlocks) {
      finalCodewords.push(block[index]);
    }
  }

  return finalCodewords;
};

const getFormatBits = (maskPattern: number): number => {
  const data = (FORMAT_ERROR_CORRECTION_BITS << 3) | maskPattern;
  let remainder = data;

  for (let index = 0; index < 10; index++) {
    remainder = (remainder << 1) ^ (((remainder >>> 9) & 1) * FORMAT_GENERATOR);
  }

  return ((data << 10) | (remainder & 0x3ff)) ^ FORMAT_MASK;
};

const drawFormatBits = (work: QrWorkMatrix, maskPattern: number): void => {
  const bits = getFormatBits(maskPattern);
  const isDark = (index: number): boolean => ((bits >>> index) & 1) !== 0;

  for (let index = 0; index <= 5; index++) {
    setReservedModule(work, index, 8, isDark(index));
    setReservedModule(work, 8, index, isDark(index));
  }

  setReservedModule(work, 7, 8, isDark(6));
  setReservedModule(work, 8, 8, isDark(7));
  setReservedModule(work, 8, 7, isDark(8));

  for (let index = 9; index < 15; index++) {
    setReservedModule(work, 8, 14 - index, isDark(index));
  }

  for (let index = 0; index < 8; index++) {
    setReservedModule(work, 8, SIZE - 1 - index, isDark(index));
  }

  for (let index = 8; index < 15; index++) {
    setReservedModule(work, SIZE - 15 + index, 8, isDark(index));
  }

  setReservedModule(work, SIZE - 8, 8, true);
};

const maskModule = (maskPattern: number, row: number, col: number): boolean => {
  switch (maskPattern) {
    case 0:
      return (row + col) % 2 === 0;
    case 1:
      return row % 2 === 0;
    case 2:
      return col % 3 === 0;
    case 3:
      return (row + col) % 3 === 0;
    case 4:
      return (Math.floor(row / 2) + Math.floor(col / 3)) % 2 === 0;
    case 5:
      return ((row * col) % 2) + ((row * col) % 3) === 0;
    case 6:
      return (((row * col) % 2) + ((row * col) % 3)) % 2 === 0;
    case 7:
      return (((row + col) % 2) + ((row * col) % 3)) % 2 === 0;
    default:
      return false;
  }
};

const placeData = (work: QrWorkMatrix, codewords: number[], maskPattern: number): void => {
  const totalBits = codewords.length * 8;
  let bitIndex = 0;
  let upward = true;

  for (let rightCol = SIZE - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) {
      rightCol--;
    }

    for (let rowOffset = 0; rowOffset < SIZE; rowOffset++) {
      const row = upward ? SIZE - 1 - rowOffset : rowOffset;

      for (let colOffset = 0; colOffset < 2; colOffset++) {
        const col = rightCol - colOffset;

        if (work.reserved[row][col]) {
          continue;
        }

        const codeword = codewords[Math.floor(bitIndex / 8)] ?? 0;
        let dark =
          bitIndex < totalBits && ((codeword >>> (7 - (bitIndex % 8))) & 1) !== 0;

        if (maskModule(maskPattern, row, col)) {
          dark = !dark;
        }

        work.modules[row][col] = dark;
        bitIndex++;
      }
    }

    upward = !upward;
  }
};

const runPenalty = (runLength: number): number =>
  runLength >= 5 ? 3 + (runLength - 5) : 0;

const matchesPattern = (
  modules: QrMatrix,
  startRow: number,
  startCol: number,
  rowStep: number,
  colStep: number,
  pattern: boolean[]
): boolean => {
  for (let index = 0; index < pattern.length; index++) {
    if (modules[startRow + index * rowStep][startCol + index * colStep] !== pattern[index]) {
      return false;
    }
  }

  return true;
};

const calculatePenalty = (modules: QrMatrix): number => {
  let penalty = 0;
  let darkModules = 0;

  for (let row = 0; row < SIZE; row++) {
    let runColor = modules[row][0];
    let runLength = 1;

    for (let col = 0; col < SIZE; col++) {
      if (modules[row][col]) {
        darkModules++;
      }

      if (col === 0) {
        continue;
      }

      if (modules[row][col] === runColor) {
        runLength++;
      } else {
        penalty += runPenalty(runLength);
        runColor = modules[row][col];
        runLength = 1;
      }
    }

    penalty += runPenalty(runLength);
  }

  for (let col = 0; col < SIZE; col++) {
    let runColor = modules[0][col];
    let runLength = 1;

    for (let row = 1; row < SIZE; row++) {
      if (modules[row][col] === runColor) {
        runLength++;
      } else {
        penalty += runPenalty(runLength);
        runColor = modules[row][col];
        runLength = 1;
      }
    }

    penalty += runPenalty(runLength);
  }

  for (let row = 0; row < SIZE - 1; row++) {
    for (let col = 0; col < SIZE - 1; col++) {
      const color = modules[row][col];
      if (
        modules[row][col + 1] === color &&
        modules[row + 1][col] === color &&
        modules[row + 1][col + 1] === color
      ) {
        penalty += 3;
      }
    }
  }

  const finderPattern = [
    true,
    false,
    true,
    true,
    true,
    false,
    true,
    false,
    false,
    false,
    false,
  ];
  const reversedFinderPattern = [...finderPattern].reverse();

  for (let row = 0; row < SIZE; row++) {
    for (let col = 0; col <= SIZE - finderPattern.length; col++) {
      if (
        matchesPattern(modules, row, col, 0, 1, finderPattern) ||
        matchesPattern(modules, row, col, 0, 1, reversedFinderPattern)
      ) {
        penalty += 40;
      }
    }
  }

  for (let col = 0; col < SIZE; col++) {
    for (let row = 0; row <= SIZE - finderPattern.length; row++) {
      if (
        matchesPattern(modules, row, col, 1, 0, finderPattern) ||
        matchesPattern(modules, row, col, 1, 0, reversedFinderPattern)
      ) {
        penalty += 40;
      }
    }
  }

  const totalModules = SIZE * SIZE;
  penalty += Math.floor(Math.abs(darkModules * 20 - totalModules * 10) / totalModules) * 10;

  return penalty;
};

export const createQrMatrix = (text: string): QrMatrix => {
  const codewords = createFinalCodewords(text);
  let bestMatrix: QrMatrix | null = null;
  let bestPenalty = Number.POSITIVE_INFINITY;

  for (let maskPattern = 0; maskPattern < 8; maskPattern++) {
    const work = createBaseMatrix();
    placeData(work, codewords, maskPattern);
    drawFormatBits(work, maskPattern);

    const penalty = calculatePenalty(work.modules);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMatrix = work.modules;
    }
  }

  if (bestMatrix === null) {
    throw new Error("Unable to generate QR code");
  }

  return bestMatrix;
};

export const createQrSvgPath = (
  matrix: QrMatrix,
  quietZone = QR_QUIET_ZONE
): string => {
  const path: string[] = [];

  for (let row = 0; row < matrix.length; row++) {
    for (let col = 0; col < matrix[row].length; col++) {
      if (matrix[row][col]) {
        path.push(`M${col + quietZone} ${row + quietZone}h1v1h-1z`);
      }
    }
  }

  return path.join("");
};
