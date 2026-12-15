// Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE.
import { ethers } from "ethers";

/** A fresh 32-byte random secret. Use a new one for every delivery code, move and vote. */
export const newSecret = () => ethers.hexlify(ethers.randomBytes(32));
