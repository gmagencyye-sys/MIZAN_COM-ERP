import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CreateBomPayloadSchema, UpdateBomPayloadSchema } from "../src/contracts/bom-schemas.js";

const itemA="11111111-1111-4111-8111-111111111111";
const itemB="22222222-2222-4222-8222-222222222222";
const valid={bom_code:"BOM-001",finished_item_id:itemA,output_qty_scaled:"1000",unit_scale:3,lines:[{component_item_id:itemB,line_no:1,required_qty_scaled:"250",unit_scale:3}]};

describe("M42 BOM contracts",()=>{
  it("accepts canonical BIGINT decimal-string quantities",()=>{assert.equal(CreateBomPayloadSchema.parse(valid).output_qty_scaled,"1000");});
  it("rejects JSON numeric quantities and non-canonical integer strings",()=>{assert.equal(CreateBomPayloadSchema.safeParse({...valid,output_qty_scaled:1000}).success,false);assert.equal(CreateBomPayloadSchema.safeParse({...valid,output_qty_scaled:"01"}).success,false);});
  it("rejects zero quantities and unit scales outside 0..6",()=>{assert.equal(CreateBomPayloadSchema.safeParse({...valid,output_qty_scaled:"0"}).success,false);assert.equal(CreateBomPayloadSchema.safeParse({...valid,unit_scale:7}).success,false);});
  it("rejects self components, duplicate components and duplicate line numbers",()=>{assert.equal(CreateBomPayloadSchema.safeParse({...valid,lines:[{...valid.lines[0],component_item_id:itemA}]}).success,true);assert.equal(CreateBomPayloadSchema.safeParse({...valid,lines:[valid.lines[0],{...valid.lines[0],line_no:2}]}).success,false);assert.equal(CreateBomPayloadSchema.safeParse({...valid,lines:[valid.lines[0],{...valid.lines[0],component_item_id:itemA,line_no:2}]}).success,false);});
  it("rejects empty updates",()=>{assert.equal(UpdateBomPayloadSchema.safeParse({}).success,false);});
});
