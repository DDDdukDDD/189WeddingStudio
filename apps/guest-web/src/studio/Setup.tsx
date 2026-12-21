import { useEffect, useRef, useState, type ReactNode } from "react";
import { PrepList, type PrepStep } from "./PrepPane";

const SITE = "189weddingstudio.pages.dev/studio";
const STEPS = ["ภาพรวม", "อุปกรณ์", "ต่ออุปกรณ์", "โปรแกรม", "ลองใช้จริง"];

type ModeId = "backdrop" | "mobile" | "print";
const MODES: Array<{ id: ModeId; name: string; outcome: string; who: string }> = [
  {
    id: "backdrop",
    name: "กล้อง + QR",
    outcome: "ถ่ายหน้า backdrop ด้วยกล้อง รูปขึ้นคอมเอง แขกสแกน QR รับรูป",
    who: "เหมาะกับช่างภาพ ใช้คอมหนึ่งเครื่อง ไม่ต้องติดตั้งโปรแกรมของเรา",
  },
  {
    id: "mobile",
    name: "มือถือหรือ iPad + QR",
    outcome: "ถ่ายด้วยมือถือ แล้วให้แขกสแกน QR จากเครื่องเดียวกัน",
    who: "เริ่มง่ายที่สุด ใช้ลองระบบครั้งแรก หรือเป็นแผนสำรอง",
  },
  {
    id: "print",
    name: "กล้อง + QR + พิมพ์",
    outcome: "แขกได้ทั้งรูปพิมพ์และไฟล์ในมือถือ เน็ตหลุดก็ยังทำงานต่อได้",
    who: "ต้องติดตั้งโปรแกรมบนโน้ตบุ๊ก Windows ให้คนที่ถนัดคอมทำครั้งแรก",
  },
];

/** What the system can see for itself, when the guide is opened inside Studio. */
export interface SetupLive {
  eventId: string;
  eventName: string;
  cameraOn: boolean;
  fromCamera: number;
  photos: number;
  cards: number;
  onCamera: () => void;
  onStudio: () => void;
}

const GEAR = {
  camera: <><path d="M4 16h12l5-8h14l5 8h4v24H4z" /><circle cx="25" cy="27" r="8" /></>,
  phone: <><rect x="14" y="4" width="20" height="40" rx="3" /><path d="M21 39h6" /></>,
  laptop: <><rect x="9" y="10" width="30" height="21" rx="2" /><path d="M3 37h42l-3-6H6z" /></>,
  guest: <><rect x="14" y="4" width="20" height="40" rx="3" /><path d="M19 14h4v4h-4zM26 14h4v4h-4zM19 22h4v4h-4zM26 22h4v4h-4z" /></>,
  printer: <><path d="M13 18V6h22v12M13 34H5V18h38v16h-8" /><path d="M13 28h22v14H13z" /></>,
};
type Part = [keyof typeof GEAR, string] | string;

/** What joins to what. The words between two things say how. */
const Wire = ({ parts }: { parts: Part[] }) => (
  <div className="wire" role="img" aria-label={parts.map((p) => (typeof p === "string" ? p : p[1])).join(" ต่อด้วย ")}>
    {parts.map((p) =>
      typeof p === "string" ? (
        <span key={p}>{p}</span>
      ) : (
        <b key={p[1]}>
          <svg viewBox="0 0 48 48" aria-hidden="true">{GEAR[p[0]]}</svg>
          {p[1]}
        </b>
      )
    )}
  </div>
);
const WIRES: Record<ModeId, Part[]> = {
  backdrop: [["camera", "กล้อง"], "สาย USB", ["laptop", "คอม"], "สแกน QR", ["guest", "มือถือแขก"]],
  mobile: [["phone", "มือถือเรา"], "สแกน QR", ["guest", "มือถือแขก"]],
  print: [["camera", "กล้อง"], "สาย USB", ["laptop", "โน้ตบุ๊ก"], "สาย USB", ["printer", "เครื่องพิมพ์"]],
};

const Shots = ({ files, first, end }: { files: string; first: string; end: string }) => (
  <ol className="shots4">
    {[
      ["ถ่าย", first, "start-photos"],
      ["แตะรูปที่ชอบ", "รูปเข้าไปอยู่ในกรอบทันที", "start-card"],
      ["กด “สร้าง QR”", end, "start-qr"],
      ["แขกได้รูป", "แขกกด “บันทึกรูป” หรือส่งต่อใน LINE", "guest"],
    ].map(([title, text, file]) => (
      <li key={title}>
        <b>{title}</b>
        <p>{text}</p>
        <img src={`${files}/${file}.jpg`} alt="" />
      </li>
    ))}
  </ol>
);

const Things = ({ must, nice }: { must: Array<[string, string]>; nice?: Array<[string, string]> }) => (
  <>
    {([["ต้องมี", must], ["มีแล้วดี", nice]] as const).map(
      ([title, items]) =>
        items && (
          <div key={title}>
            <h3>{title}</h3>
            <dl>
              {items.map(([name, why]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{why}</dd>
                </div>
              ))}
            </dl>
          </div>
        )
    )}
  </>
);

/** The cable alone does nothing: say what carries the photo at each hop. */
const Journey = ({ folder, screen }: { folder: string; screen: string }) => (
  <>
    <h3>รูปจากกล้องขึ้นจอได้อย่างไร</h3>
    <ol className="steps">
      <li>
        <b>กดชัตเตอร์</b> รูปวิ่งผ่านสาย USB เข้าคอม
      </li>
      <li>
        <b>โปรแกรมของกล้องรับรูป</b> แล้วเก็บลงโฟลเดอร์ “{folder}” ให้เอง
      </li>
      <li>
        <b>{screen}เฝ้าดูโฟลเดอร์นั้นอยู่</b> มีรูปใหม่เมื่อไร ก็ดึงขึ้นจอให้ภายในไม่กี่วินาที
      </li>
    </ol>
    <p>
      เสียบสายอย่างเดียวรูปยังไม่เข้า ต้องเปิดโปรแกรมของกล้องไว้ด้วย และทั้งโปรแกรมของกล้องกับ{screen}ต้องใช้โฟลเดอร์เดียวกัน
      ตั้งครั้งแรกครั้งเดียว วันงานแค่เปิดไว้ทั้งสองอย่าง
    </p>
  </>
);

const Done = ({ children }: { children: ReactNode }) => (
  <p className="ok">
    <b>ผ่านเมื่อ</b> {children}
  </p>
);

/** Words on the camera makers' own menus, from their manuals. Models differ, so each ends in the same test. */
const BRANDS: Array<{ name: string; app: string; body: ReactNode; folder: ReactNode }> = [
  {
    name: "Canon",
    app: "EOS Utility",
    body: <>เสียบสาย เปิดกล้อง ถ้ากล้องมีเมนู <b>Choose USB connection app</b> ให้เลือก <b>Photo Import/Remote Control</b></>,
    folder: <>เปิด <b>EOS Utility</b> เลือกถ่ายผ่านคอม (Remote Shooting) แล้วตั้ง <b>Destination</b> หรือ <b>Destination Folder</b></>,
  },
  {
    name: "Sony",
    app: "Imaging Edge Desktop",
    body: <>ตั้งโหมด USB ในกล้องเป็น <b>PC Remote</b> และตั้งที่เก็บรูป (Still Img. Save Dest.) เป็น <b>PC+Camera</b> แล้วเสียบสาย</>,
    folder: <>เปิด <b>Remote</b> ใน Imaging Edge Desktop แล้วเลือกโฟลเดอร์ที่ช่อง <b>Save in</b></>,
  },
  {
    name: "Nikon",
    app: "NX Tether",
    body: <>ปิดกล้องก่อน เสียบสายเข้าคอมโดยตรง ไม่ผ่านตัวแปลง แล้วค่อยเปิดกล้อง</>,
    folder: <>เปิด <b>NX Tether</b> ตั้ง <b>Destination</b> เป็น <b>Computer + Card</b> แล้วกด <b>Browse</b></>,
  },
  {
    name: "Fujifilm",
    app: "FUJIFILM TETHER APP",
    body: <>ตั้งโหมดเชื่อมต่อในกล้องเป็น <b>USB TETHER SHOOTING AUTO</b> แล้วเสียบสาย</>,
    folder: <>เปิด <b>FUJIFILM TETHER APP</b> แล้วหาช่องที่ให้เลือกโฟลเดอร์เก็บรูป</>,
  },
  {
    name: "ใช้ Lightroom",
    app: "Lightroom Classic หรือ Capture One",
    body: <>เสียบสาย เปิดกล้อง แล้วต่อกล้องในโปรแกรมที่ใช้อยู่ตามปกติ</>,
    folder: <>ตั้งปลายทางของการถ่ายผ่านคอม (Destination หรือ Capture folder)</>,
  },
];

function CameraProgram({ folder }: { folder: ReactNode }) {
  const [brand, setBrand] = useState(() => localStorage.getItem("189_camera") || "Canon");
  return (
    <>
      <h3>กล้องยี่ห้ออะไร</h3>
      <div className="opts no-print" role="group" aria-label="ยี่ห้อกล้อง">
        {BRANDS.map((b) => (
          <button
            key={b.name}
            aria-pressed={brand === b.name}
            onClick={() => {
              setBrand(b.name);
              localStorage.setItem("189_camera", b.name);
            }}
          >
            {b.name}
          </button>
        ))}
      </div>
      {BRANDS.map((b) => (
        <div key={b.name} className={b.name === brand ? "part" : "part paper"}>
          <h3 className="paper">{b.name}</h3>
          <ol className="steps">
            <li>
              ติดตั้ง <b>{b.app}</b> บนคอม โหลดจากเว็บของผู้ผลิต
            </li>
            <li>
              ตั้งกล้องให้ถ่าย <b>JPG</b> หรือ <b>RAW+JPG</b> ถ้าเป็น RAW อย่างเดียว รูปจะไม่ขึ้น
            </li>
            <li>{b.body}</li>
            <li>
              {b.folder} ให้เก็บรูปลง{folder}
            </li>
            <li>ถ่ายหนึ่งรูป แล้วเปิดโฟลเดอร์นั้นดู</li>
          </ol>
        </div>
      ))}
      <Done>มีไฟล์รูปอยู่ในโฟลเดอร์ ชื่อเมนูอาจต่างกันบ้างตามรุ่นกล้อง ถ้าหาไม่เจอ ส่งชื่อรุ่นมาถามเจ้าของระบบได้</Done>
    </>
  );
}

/** The team and the guests use the same website at different addresses. */
const Doors = ({ camera }: { camera?: boolean }) => (
  <>
    <h3>ใครเปิดเว็บตรงไหน</h3>
    <dl>
      {camera && (
        <div>
          <dt>คอมที่ต่อกล้อง</dt>
          <dd>
            เปิด <a href={`https://${SITE}`}>{SITE}</a> ด้วย Chrome หรือ Edge ใส่รหัสทีมงาน
          </dd>
        </div>
      )}
      <div>
        <dt>{camera ? "iPad หรือมือถือของผู้ช่วย (ถ้ามี)" : "มือถือหรือ iPad ของเรา"}</dt>
        <dd>
          {camera ? "ลิงก์และรหัสเดียวกับคอม เลือกงานเดียวกัน รูปจากกล้องจะขึ้นให้ด้วย" : <>เปิด <a href={`https://${SITE}`}>{SITE}</a> ใส่รหัสทีมงาน</>}
        </dd>
      </div>
      <div>
        <dt>มือถือแขก</dt>
        <dd>ไม่ต้องพิมพ์ลิงก์และไม่ต้องมีรหัส แค่สแกน QR เห็นเฉพาะการ์ดของงานนั้น เข้าหน้าทีมงานไม่ได้</dd>
      </div>
    </dl>
    <p className="ok">
      <b>ลิงก์ของทีมงานต้องมี /studio ต่อท้าย</b> ถ้าเปิดแล้วเจอช่องให้กรอกรหัสใต้รูป นั่นคือหน้าของแขก และอย่าให้รหัสทีมงานกับแขก
      หรือวางเครื่องที่เปิดหน้าทีมงานทิ้งไว้โดยไม่มีคนดูแล
    </p>
  </>
);

const SignIn = ({ inside }: { inside: boolean }) =>
  inside ? null : (
    <li>
      เปิด <a href={`https://${SITE}`}>{SITE}</a> ใส่รหัสทีมงานที่เจ้าของระบบให้มา แล้วเลือกงานที่ชื่อบนสุดของจอ
    </li>
  );

/** The five parts of one way of working. Text only: the last part adds what the system can check. */
function pages(mode: ModeId, files: string, inside: boolean): ReactNode[] {
  if (mode === "mobile")
    return [
      <>
        <p className="lead">ถ่ายด้วยมือถือ แตะรูป แล้วหันจอให้แขกสแกน</p>
        <Wire parts={WIRES.mobile} />
        <Shots files={files} first="ถ่ายจากหน้า Studio หรือเลือกรูปที่มีในเครื่อง" end="หันจอให้แขกสแกนด้วยกล้องมือถือ" />
      </>,
      <Things
        must={[
          ["มือถือหรือ iPad 1 เครื่อง", "ใช้ทั้งถ่ายและโชว์ QR จอใหญ่แขกสแกนง่ายกว่า"],
          ["อินเทอร์เน็ต", "เน็ตมือถือก็พอ ถ้าไม่มีเน็ตจะทำ QR ไม่ได้"],
          ["มือถืออีก 1 เครื่อง", "ไว้ลองสแกนแทนแขกก่อนเริ่มงาน"],
        ]}
        nice={[
          ["แบตสำรอง", "เปิดจอค้างทั้งงาน แบตหมดเร็ว"],
          ["ขาตั้ง iPad", "วางบนโต๊ะให้แขกสแกนเอง ไม่ต้องถือ"],
        ]}
      />,
      <>
        <ol className="steps">
          <li>ชาร์จให้เต็ม แล้วเสียบแบตสำรองไว้</li>
          <li>ปิด Wi-Fi ของสถานที่ถ้าช้า แล้วใช้เน็ตมือถือแทน</li>
          <li>ตั้งเวลาพักจอให้นานที่สุด</li>
        </ol>
        <h3>อยากใช้รูปจากกล้องใหญ่ด้วย</h3>
        <p>
          ใช้แอปมือถือของกล้องดึงรูปเข้ามือถือก่อน แล้วเลือกรูปในหน้า Studio ทางนี้ต้องเลือกเองทุกครั้ง
          และถ้ามือถือต่อ Wi-Fi ของกล้องอยู่ ให้ตัดออกก่อน ไม่อย่างนั้นจะไม่มีเน็ตส่งรูป ถ้าอยากให้รูปขึ้นเอง ใช้แบบ “กล้อง + QR”
        </p>
      </>,
      <>
        <p>ไม่ต้องติดตั้งอะไร เปิดในเบราว์เซอร์ได้เลย</p>
        <ol className="steps">
          <li>
            เปิด <a href={`https://${SITE}`}>{SITE}</a> ด้วย Safari หรือ Chrome แล้วใส่รหัส
          </li>
          <li>กดแชร์หรือเมนูของเบราว์เซอร์ แล้วเลือก “เพิ่มไปยังหน้าจอโฮม” ครั้งหน้าแตะไอคอนเปิดได้เลย</li>
        </ol>
      </>,
      <>
      <Doors />
      <h3>ลองหนึ่งรอบ</h3>
      <ol className="steps">
        <SignIn inside={inside} />
        <li>
          แตะรูป<b>กล้อง</b>เพื่อถ่ายเดี๋ยวนั้น หรือแตะเครื่องหมาย <b>+</b> เพื่อเลือกรูปที่มีในมือถือ
          <img src={`${files}/start-add.jpg`} alt="ปุ่มกล้องและปุ่มบวกอยู่เหนือรูป" />
        </li>
        <li>แตะรูปที่ขึ้นมา ดูการ์ดด้านบน แล้วกด “สร้าง QR”</li>
        <li>มือถืออีกเครื่อง ปิด Wi-Fi แล้วสแกน กด “บันทึกรูป”</li>
      </ol>
      </>,
    ];

  if (mode === "print")
    return [
      <>
        <p className="lead">แขกได้รูปพิมพ์กลับบ้าน และสแกน QR บนรูปเพื่อรับไฟล์</p>
        <Wire parts={WIRES.print} />
        <Shots files={files} first="รูปจากกล้องขึ้นจอโน้ตบุ๊กเอง" end="เครื่องพิมพ์ออกรูปให้พร้อมกัน" />
        <Journey folder="watch_in" screen="โปรแกรมของเรา" />
      </>,
      <Things
        must={[
          ["โน้ตบุ๊ก Windows", "ลงโปรแกรมของเราไว้ ใช้คุมกล้องและเครื่องพิมพ์"],
          ["เครื่องพิมพ์รูปแบบ dye-sub ขนาด 4×6", "เช่น DNP DS-RX1HS ถ้าใช้กรอบ 2×6 ต้องตัดครึ่ง 2 นิ้วได้"],
          ["กระดาษและหมึก", "เผื่อไว้อีก 30% ของจำนวนแขก"],
          ["กล้องและสาย USB ที่ส่งข้อมูลได้", "สายชาร์จบางเส้นใช้ไม่ได้ ลองก่อนวันงาน"],
          ["ปลั๊กพ่วง", "เครื่องพิมพ์กินไฟมาก อย่าใช้ปลั๊กเดียวกับไฟสตูดิโอ"],
        ]}
        nice={[
          ["เราเตอร์ Wi-Fi ของทีม", "จำเป็นเมื่อมี iPad ให้แขกหรือมือถือผู้ช่วย"],
          ["เน็ตมือถือสำรอง", "ไม่มีเน็ตก็พิมพ์ได้ แต่แขกจะได้ไฟล์หลังเน็ตกลับมา"],
        ]}
      />,
      <>
        <ol className="steps">
          <li>วางเครื่องพิมพ์บนโต๊ะที่นิ่ง ใส่กระดาษและหมึก เปิดเครื่อง</li>
          <li>ต่อสาย USB จากเครื่องพิมพ์เข้าโน้ตบุ๊กโดยตรง ไม่ผ่านตัวแยก USB</li>
          <li>ต่อสาย USB จากกล้องเข้าโน้ตบุ๊ก เก็บสายแนบพื้นไม่ให้แขกสะดุด</li>
          <li>เสียบปลั๊กโน้ตบุ๊ก และตั้งไม่ให้พักเครื่องเอง</li>
          <li>ถ้าใช้ iPad ให้แขก ต่อ iPad กับโน้ตบุ๊กเข้า Wi-Fi วงเดียวกัน</li>
        </ol>
        <Done>Windows เห็นเครื่องพิมพ์ในหน้า Printers</Done>
      </>,
      <>
        <p className="ok">
          <b>ทำครั้งเดียวต่อเครื่อง</b> ถ้าไม่ถนัดคอม ให้เจ้าของระบบทำขั้นนี้ให้
        </p>
        <h3>โปรแกรมของเรา</h3>
        <ol className="steps">
          <li>
            ติดตั้ง <a href="https://nodejs.org/dist/v22.24.0/node-v22.24.0-x64.msi">Node.js รุ่น 22</a> กด Next จนเสร็จ
            เป็นตัวช่วยที่โปรแกรมเราต้องใช้ ต้องเป็นรุ่น 22 รุ่นใหม่กว่านี้ยังติดตั้งไม่ผ่าน
          </li>
          <li>
            โหลด{" "}
            <a href="https://github.com/DDDdukDDD/189WeddingStudio/archive/refs/heads/main.zip">ชุดโปรแกรม (.zip)</a>{" "}
            คลิกขวา เลือก Extract All ไปไว้ที่ Desktop
          </li>
          <li>
            ขอไฟล์ชื่อ <b>.env</b> จากเจ้าของระบบ แล้ววางข้าง START_STUDIO ไฟล์นี้เก็บรหัสของร้าน
            ใช้ส่งรูปขึ้นเว็บให้แขก ห้ามส่งต่อให้คนอื่น
          </li>
          <li>
            ดับเบิลคลิก <b>START_STUDIO</b> ครั้งแรกรอ 1 ถึง 2 นาที หน้าจอจะเปิดเอง หน้าต่างสีดำย่อได้ แต่ห้ามปิด
          </li>
        </ol>
        <h3>เครื่องพิมพ์</h3>
        <ol className="steps">
          <li>ติดตั้งไดรเวอร์ของเครื่องพิมพ์ แล้วตั้งกระดาษใน Windows เป็น 4×6 แบบไร้ขอบ</li>
          <li>ในหน้าจอของเรา ไปที่ “ตั้งค่า” เลือก “เครื่องพิมพ์และกล้อง” เลือกเครื่องพิมพ์ แล้วบันทึก</li>
        </ol>
        <CameraProgram
          folder={
            <>
              โฟลเดอร์ <b>watch_in</b> ซึ่งอยู่ในโฟลเดอร์โปรแกรมของเรา ข้างใน <b>runtime</b> รูปที่ลงโฟลเดอร์นี้จะขึ้นจอเอง
            </>
          }
        />
      </>,
      <>
        <p>ทำบนโน้ตบุ๊กที่ต่อเครื่องพิมพ์ เปิดเมนู “เตรียมงาน” บนเครื่องนั้นไว้ข้างๆ ระบบจะติ๊กข้อที่ตรวจเองได้ให้</p>
        <ol className="steps">
          <li>ดับเบิลคลิก START_STUDIO แล้วสร้างงาน ใส่ชื่อคู่และวันที่</li>
          <li>ถ่ายหนึ่งรูป รูปต้องขึ้นจอเอง</li>
          <li>ไปที่ “ตั้งค่า” กด “พิมพ์ทดสอบ 1 แผ่น” ดูเส้นตัด สีผิว และสระภาษาไทย</li>
          <li>แตะรูป ติ๊ก “พิมพ์ด้วย” แล้วกด “สร้าง QR และพิมพ์”</li>
          <li>สแกน QR จากแผ่นที่พิมพ์ ด้วยมือถือที่ปิด Wi-Fi</li>
        </ol>
        <Done>รูปพิมพ์ออกมาสวย และไฟล์ขึ้นบนมือถือ</Done>
      </>,
    ];

  return [
    <>
      <p className="lead">ถ่ายหน้า backdrop แล้วรูปขึ้นจอเอง แขกสแกน QR ได้รูปใส่กรอบเข้ามือถือตรงนั้นเลย</p>
      <Wire parts={WIRES.backdrop} />
      <p>คนหน้างานทำแค่ถ่าย แตะรูป และกดสร้าง QR ส่วนใส่กรอบ ใส่ชื่อบ่าวสาว และส่งรูป ระบบทำให้ ไม่ต้องก๊อปรูปเอง</p>
      <Journey folder="รูปวันนี้" screen="หน้าเว็บของเรา" />
      <Shots files={files} first="กดชัตเตอร์ตามปกติ รูปขึ้นจอเอง" end="หันจอให้แขกสแกนด้วยกล้องมือถือ" />
      <p>จบงานแล้ว บ่าวสาวได้ลิงก์เดียวที่รวมรูปของทั้งงาน</p>
    </>,
    <Things
      must={[
        ["กล้องที่ต่อคอมด้วย USB ได้", "กล้องเปลี่ยนเลนส์ของ Canon, Sony, Nikon และ Fujifilm หลายรุ่นทำได้ ถ้าไม่แน่ใจ ลองต่อดูก่อนวันงาน"],
        ["คอม Windows หรือ Mac", "มี Chrome หรือ Edge เท่านี้พอ ไม่ต้องสเปกสูง"],
        ["สาย USB ที่ส่งข้อมูลได้", "ยาวพอจากจุดถ่ายถึงโต๊ะ สายชาร์จบางเส้นใช้ไม่ได้"],
        ["อินเทอร์เน็ต", "Wi-Fi ของสถานที่ หรือแชร์จากมือถือ"],
        ["มือถือ 1 เครื่อง", "ไว้ลองสแกนแทนแขก"],
      ]}
      nice={[
        ["iPad หรือแท็บเล็ต", "ให้ผู้ช่วยใช้แตะรูปและสร้าง QR ที่โต๊ะ คอมจะได้อยู่ใกล้กล้อง เปิดงานเดียวกัน รูปขึ้นทั้งสองจอ"],
        ["ปลั๊กพ่วงและแบตกล้องสำรอง", "คอมควรเสียบไฟตลอดงาน"],
        ["สาย USB สำรอง", "เป็นชิ้นที่เสียบ่อยที่สุดเพราะโดนดึง"],
        ["เน็ตมือถืออีกค่าย", "Wi-Fi สถานที่มักช้าเมื่อแขกเต็มห้อง"],
      ]}
    />,
    <>
      <ol className="steps">
        <li>
          <b>โต๊ะ</b> ตั้งข้าง backdrop ฝั่งทางออก แขกถ่ายเสร็จเดินผ่านพอดี
        </li>
        <li>
          <b>คอม</b> วางบนโต๊ะ เสียบปลั๊ก ตั้งไม่ให้พักเครื่องเอง
        </li>
        <li>
          <b>เน็ต</b> ต่อ Wi-Fi หรือแชร์จากมือถือ แล้วลองเปิดเว็บอะไรก็ได้
        </li>
        <li>
          <b>กล้อง</b> เสียบสายเข้ากล้องแล้วเข้าคอม เก็บสายแนบพื้นด้วยเทป ไม่ให้แขกสะดุด
        </li>
        <li>
          <b>iPad ถ้ามี</b> วางบนโต๊ะให้ผู้ช่วยใช้ เปิด {SITE} ใส่รหัสทีมงาน แล้วเลือกงานเดียวกับคอม
        </li>
      </ol>
      <Done>เปิดกล้องแล้วคอมมีเสียงหรือข้อความว่าเจออุปกรณ์ใหม่</Done>
    </>,
    <>
      <p>ขั้นนี้ตั้งโปรแกรมของกล้อง ให้เก็บรูปลงโฟลเดอร์บนคอมเอง ส่วนขั้น 4 ค่อยบอกหน้าเว็บให้ดูโฟลเดอร์เดียวกัน ของเราเปิดในเว็บ ไม่ต้องติดตั้ง</p>
      <h3>สร้างโฟลเดอร์รับรูปก่อน</h3>
      <ol className="steps">
        <li>ใช้คอมเครื่องที่เสียบสายกล้อง กลับไปที่หน้าจอหลัก (Desktop)</li>
        <li>
          คลิกขวาตรงที่ว่าง เลือก <b>New → Folder</b> (ใหม่ → โฟลเดอร์) บน Mac เลือก <b>New Folder</b>
        </li>
        <li>
          ตั้งชื่อว่า <b>รูปวันนี้</b> แล้วกด Enter ตอนนี้ยังว่างอยู่ ถูกต้องแล้ว
        </li>
      </ol>
      <p>โฟลเดอร์นี้เป็นจุดนัดพบ โปรแกรมของกล้องเอารูปมาวาง แล้วหน้าเว็บของเรามาหยิบไป จึงต้องเลือกโฟลเดอร์นี้ทั้งสองที่</p>
      <CameraProgram folder={<>โฟลเดอร์ <b>รูปวันนี้</b></>} />
    </>,
    <>
    <Doors camera />
    <h3>ลองหนึ่งรอบ</h3>
    <ol className="steps">
      <SignIn inside={inside} />
      <li>
        บนคอม ใช้ Chrome หรือ Edge กด <b>ต่อกล้อง</b> แล้วกด <b>เลือกโฟลเดอร์ของกล้อง</b> เลือก Desktop แล้วเลือก <b>รูปวันนี้</b> ถ้าเบราว์เซอร์ถามว่าให้ดูไฟล์ได้ไหม กดอนุญาต
        {!inside && <img src={`${files}/start-camera.jpg`} alt="ปุ่มต่อกล้องอยู่เหนือรูปในหน้า Studio" />}
      </li>
      <li>ถ่ายหนึ่งรูป รูปจะขึ้นเองโดยไม่ต้องกดอะไร</li>
      <li>แตะรูปนั้น แล้วกด “สร้าง QR”</li>
      <li>ใช้มือถือที่ปิด Wi-Fi สแกน แล้วกด “บันทึกรูป”</li>
    </ol>
    </>,
  ];
}

const STUCK: Record<ModeId, Array<[string, string]>> = {
  backdrop: [
    ["ถ่ายแล้วรูปไม่ขึ้นจอ", "เปิดโฟลเดอร์ “รูปวันนี้” ดูก่อน ถ้าไม่มีรูปในนั้น แปลว่าโปรแกรมของกล้องเก็บไว้ที่อื่น ถ้ามีรูปแล้ว ให้กด “ต่อกล้อง” แล้วเลือกโฟลเดอร์นี้อีกครั้ง"],
    ["ปิดหน้าเว็บไปโดยไม่ตั้งใจ", "เปิดใหม่ กด “ต่อกล้อง” แล้วเลือกโฟลเดอร์เดิม รูปที่ยังไม่ขึ้นจะตามมาเอง"],
    ["เน็ตหลุด", "ถ่ายต่อได้ รูปอยู่ในคอมครบ เน็ตกลับมาแล้วรูปจะส่งขึ้นเอง แต่ระหว่างนั้นยังทำ QR ไม่ได้"],
    ["แขกเดินไปแล้ว ยังไม่ได้สแกน", "เข้าเมนู “ส่งแล้ว” แตะรูปนั้น QR จะขึ้นมาให้สแกนใหม่"],
  ],
  mobile: [
    ["กดเพิ่มรูปแล้วขึ้นไม่สำเร็จ", "มักเป็นเพราะเน็ต ย้ายไปใช้เน็ตมือถือ แล้วกด “ลองใหม่”"],
    ["แขกเดินไปแล้ว ยังไม่ได้สแกน", "เข้าเมนู “ส่งแล้ว” แตะรูปนั้น QR จะขึ้นมาให้สแกนใหม่"],
  ],
  print: [
    ["กด START_STUDIO แล้วขึ้น ERROR", "อ่านบรรทัด ERROR ส่วนใหญ่คือ Node.js ผิดรุ่น ถอนของเดิมออก แล้วติดตั้งรุ่น 22 จากขั้น “โปรแกรม”"],
    ["ถ่ายแล้วรูปไม่ขึ้นจอ", "ดูว่าโปรแกรมของกล้องเก็บรูปลงโฟลเดอร์ watch_in และกล้องไม่ได้ตั้งเป็น RAW อย่างเดียว"],
    ["สั่งพิมพ์แล้วกระดาษไม่ออก", "ดูสาย USB และกระดาษ แล้วดูใน “ตั้งค่า” ว่าเลือกเครื่องพิมพ์ตัวที่ใช้จริง"],
  ],
};

/** Choose how the event will be shot, then go through it one part at a time. */
export function Setup({ files = "/manual", live }: { files?: string; live?: SetupLive }) {
  const [at, setAt] = useState<{ mode: ModeId | null; step: number }>(() => {
    const q = new URLSearchParams(live ? "" : window.location.search);
    let kept: { mode?: string; step?: number } = {};
    try {
      kept = JSON.parse(localStorage.getItem("189_setup") || "{}");
    } catch {}
    const wanted = q.get("mode") || (live ? kept.mode : null);
    const mode = MODES.find((m) => m.id === wanted)?.id ?? null;
    const step = Number(q.get("mode") ? q.get("step") : kept.step) || 0;
    return { mode, step: Math.min(Math.max(step, 0), STEPS.length - 1) };
  });
  const top = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  const go = (mode: ModeId | null, step = 0) => {
    moved.current = true;
    setAt({ mode, step });
    try {
      localStorage.setItem("189_setup", JSON.stringify({ mode, step }));
    } catch {}
  };
  useEffect(() => {
    if (moved.current) top.current?.scrollIntoView({ block: "start" });
  }, [at]);

  const { mode, step } = at;
  if (!mode)
    return (
      <div className="setup" ref={top}>
        <h2>งานนี้จะถ่ายแบบไหน</h2>
        <div className="kinds">
          {MODES.map((m) => (
            <button key={m.id} onClick={() => go(m.id)}>
              <Wire parts={WIRES[m.id].filter((p) => typeof p !== "string")} />
              <b>{m.name}</b>
              <span>{m.outcome}</span>
              <small>{m.who}</small>
            </button>
          ))}
        </div>
      </div>
    );

  const last = step === STEPS.length - 1;
  const checks: PrepStep[] = live
    ? [
        ...(mode === "backdrop"
          ? [
              {
                id: "camera",
                title: "ต่อกล้องแล้ว",
                done: live.cameraOn,
                detail: live.cameraOn ? "กำลังรอรูปใหม่ อย่าปิดหน้านี้" : "กดปุ่ม แล้วเลือกโฟลเดอร์ “รูปวันนี้”",
                action: { label: live.cameraOn ? "ดูสถานะ" : "ต่อกล้อง", onClick: live.onCamera },
              },
              {
                id: "shoot",
                title: "รูปจากกล้องขึ้นเอง",
                done: live.fromCamera > 0,
                detail: live.fromCamera ? `ได้รับแล้ว ${live.fromCamera} รูป` : "ถ่ายหนึ่งรูป ข้อนี้จะติ๊กให้เอง",
              },
            ]
          : [
              {
                id: "shoot",
                title: "รูปแรกเข้าระบบ",
                done: live.photos > 0,
                detail: live.photos ? `มีแล้ว ${live.photos} รูป` : "ถ่ายหรือเพิ่มหนึ่งรูปในหน้า Studio",
                action: { label: "ไป Studio", onClick: live.onStudio },
              },
            ]),
        {
          id: "card",
          title: "ทำการ์ดหนึ่งใบ",
          done: live.cards > 0,
          detail: live.cards ? `ทำแล้ว ${live.cards} ใบ` : "แตะรูปใน Studio แล้วกด “สร้าง QR”",
          action: { label: "ไป Studio", onClick: live.onStudio },
        },
        { id: "scan", title: "สแกนด้วยเน็ตมือถือ", detail: "ปิด Wi-Fi ก่อนสแกน แล้วลองบันทึกรูปลงเครื่อง" },
      ]
    : [];

  return (
    <div className="setup" ref={top}>
      <div className="row">
        <h2>{MODES.find((m) => m.id === mode)!.name}</h2>
        <button className="txt no-print" onClick={() => go(null)}>
          เลือกแบบอื่น
        </button>
      </div>
      <ol className="stepper no-print" aria-label="ขั้นตอน">
        {STEPS.map((name, i) => (
          <li key={name}>
            <button aria-current={i === step ? "step" : undefined} className={i < step ? "past" : undefined} onClick={() => go(mode, i)}>
              <i>{i}</i>
              <span>{name}</span>
            </button>
          </li>
        ))}
      </ol>
      {pages(mode, files, Boolean(live)).map((body, i) => (
        // Every part is on the page, so printing gives the whole guide.
        <section key={STEPS[i]} className={i === step ? "part" : "part paper"} aria-label={STEPS[i]}>
          <h2>
            {i}. {STEPS[i]}
          </h2>
          {body}
          {i === STEPS.length - 1 && (
            <>
              {live && mode !== "print" && (
                <div className="prep">
                  <h3>ระบบตรวจให้ตอนนี้ · {live.eventName}</h3>
                  <PrepList eventId={live.eventId} steps={checks} />
                </div>
              )}
              {!live && mode !== "print" && <Done>รูปขึ้นบนมือถืออีกเครื่อง และบันทึกได้ วันงานก็ทำแบบเดียวกันนี้</Done>}
              <h3>ถ้าติดตรงไหน</h3>
              <dl>
                {STUCK[mode].map(([q, a]) => (
                  <div key={q}>
                    <dt>{q}</dt>
                    <dd>{a}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </section>
      ))}
      <div className="turn no-print">
        <button className="txt" onClick={() => (step ? go(mode, step - 1) : go(null))}>
          ย้อนกลับ
        </button>
        {!last ? (
          <button className="go fit" onClick={() => go(mode, step + 1)}>
            ต่อไป: {STEPS[step + 1]}
          </button>
        ) : live ? (
          <button className="go fit" onClick={live.onStudio}>
            ไปหน้า Studio
          </button>
        ) : (
          <a className="go fit" href="/studio">
            เปิด Studio
          </a>
        )}
      </div>
    </div>
  );
}
